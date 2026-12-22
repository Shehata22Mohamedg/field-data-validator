"""
sieving_validation.py  (fixed)

Validates daily Sieving Tracking Sheet workbooks and writes a comprehensive report.

Usage:
    python sieving-validation.py [folder]

Needs:
    pip install pandas openpyxl

Report sheets:
  Summary       - one row per sheet (file, permit, geologist, date, counts, scores, checks)
  By geologist  - the same scores pooled per Field Geologist
  Row by row    - every data row with status and issues
  Issues        - one line per issue (file, sheet, Excel row, column, check, message, value)
"""

import json
import math
import re
import sys
from datetime import date, datetime, time
from pathlib import Path

import pandas as pd
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

# =====================================================
# CONFIGURATION
# =====================================================

ROOT_FOLDER = r"C:\Users\Helal-Store\Downloads\Sieving"
OUTPUT_REPORT = r"E:\Sieving_Validation_Report.xlsx"
COMBINED_OUTPUT = r"E:\Combined_Sieving_Data.xlsx"

EXCLUDE_FILES = {
#    "MGM Sieving Tracking Sheet.xlsx",
#    "MGM Sieving Tracking Sheets.xlsx",
#    "Sample sieving RECON _SOF_PR3833.xlsx",
#    "Sieving Tracking Sheet_PR3833.xlsx",
    "Combined_Sieving_Data.xlsx",
    "Sieving_Validation_Report.xlsx",
}

SETTINGS_FILE_NAME = "validation_settings.json"


def strict_file_name():
    f = S["fileName"]
    return re.compile(
        r"^(?P<date>\d{8})_" + re.escape(f["title"]) + "_" + re.escape(f["permitPrefix"])
        + r"(?P<permit>\d+)_(?P<initials>[A-Z]{2,4})\.xlsx$"
    )


def file_name_standard():
    f = S["fileName"]
    return f"DDMMYYYY_{f['title']}_{f['permitPrefix']}<permit>_<INITIALS>.xlsx"


def file_name_example():
    f = S["fileName"]
    return f"06122026_{f['title']}_{f['permitPrefix']}3829_SD.xlsx"

# Accepts 7 or 8 digits for the date, flexible separators, optional PR
LENIENT_FILE_NAME = re.compile(
    r"^(?P<date>\d{7,8})[_\s-]+(?P<title>S(?:ei|ie)ving[_\s]+Tracking[_\s]+Sheet)"
    r"[_\s-]*(?:PR)?(?P<permit>\d+)[_\s-]+(?P<initials>[A-Za-z]{2,5})\.xlsx$",
    re.IGNORECASE,
)

# Very loose fallback: extract permit and optional initials from any filename
FALLBACK_FILE_NAME = re.compile(
    r"^(?P<date>\d*)[_\s-]*(?P<title>.*?)[_\s-]*(?:PR)?(?P<permit>\d+)"
    r"(?:[_\s-]+(?P<initials>[A-Za-z]{2,5}))?\.xlsx$",
    re.IGNORECASE,
)

MAX_HEADER_SCAN_ROWS = 20
EXCEL_EPOCH = date(1899, 12, 30)

# =====================================================
# DEFAULT SETTINGS
# =====================================================

DEFAULT_SETTINGS = {
    "version": 1,
    "fileName": {"title": "Sieving_Tracking_Sheet", "permitPrefix": "PR"},
    "sheetName": "Sieving Tracking Sheet",
    "lookupSheetName": "Look Up",
    "headerRow": 7,
    "columns": [
        {"key": "Permit",          "label": "Permit"},
        {"key": "SampleID",        "label": "SampleID"},
        {"key": "Sample_Type",     "label": "Sample Type"},
        {"key": "Sieved_Status",   "label": "Sieved Status (Yes/No)"},
        {"key": "Technician",      "label": "Responisble Technician"},
        {"key": "Field_Geologist", "label": "Field Geologist"},
        {"key": "Sieving_Duration","label": "Sieving Duration"},
        {"key": "XRF_Weight",      "label": "XRF Weight"},
        {"key": "Sample_Weight_g", "label": "Sample Weight (g)"},
        {"key": "Date",            "label": "Date"},
        {"key": "Sample_Location", "label": "Sample Location"},
        {"key": "SOF_Box_Number",  "label": "SOF Box Number"},
        {"key": "XRF_Box_Number",  "label": "XRF Box Number"},
        {"key": "Comment",         "label": "Comment"},
    ],
    "aliases": {
        "Responisble Technician": ["Responsible Technician", "Responsible Tech", "Technician"],
        "Sieved Status (Yes/No)": ["Sieved Status", "Sieved"],
        "Sample Weight (g)":      ["Sample Weight", "Sample Weight g", "Sample Weight(g)"],
        "Sample Type":            ["SampleType", "Sample_Type"],
        "SOF Box Number":         ["SOF Box No", "SOF BoxNo"],
        "XRF Box Number":         ["XRF Box No", "XRF BoxNo"],
    },
    "lists": {
        "Sample_Type": ["SOF", "SOC", "STD", "BLK", "DUP"],
        "Sieved_Status": ["Yes", "No"],
        "Technician": [
            "Abdellahi", "Fadel", "Hamoud", "Mohamedou", "Saleck", "Bamba",
            "Houssein", "Oumar", "Ahmedou", "Sidi", "Lehbib", "Hamza",
            "Isselmou", "Hamdi", "Mohamed", "Bechar", "Ousman", "Haroun",
            "Demba", "Hicham",
        ],
        "Field_Geologist": [
            "Moctar Keïta", "Mohamed Elbehairy", "Mawa El Aghib",
            "Isselkou Djiedje", "Abdoulay Ba", "Med Vall", "Dahane",
            "Alassane Dembele", "Ahmed Youssouf", "Sid'ahmed Diya",
            "Jonathan KOMLA NYADZI",
        ],
        "Permit": [
            "3446", "3833", "3829", "3557", "3531", "3836", "3835",
            "3797", "3794", "3796", "3795", "3555", "3661", "3798", "3419",
        ],
    },
    "limits": {
        "durationMin": 5,
        "durationMax": 120,
        "xrfWeightMin": 20,
        "xrfWeightMax": 150,
        "sampleWeightMin": 100,
        "sampleWeightMax": 250,
        "sampleIdDigits": 7,
        "dateSanityYears": 2,
    },
    "requirements": {
        "Permit":           "RRRRR",
        "SampleID":         "RRRRR",
        "Sample_Type":      "RRRRR",
        "Sieved_Status":    "RRRRR",
        "Technician":       "RRRRR",
        "Field_Geologist":  "RRRRR",
        "Sieving_Duration": "RRRRR",
        "XRF_Weight":       "RRRRR",
        "Sample_Weight_g":  "RRRRR",
        "Date":             "RRRRR",
        "Sample_Location":  "OOOOO",
        "SOF_Box_Number":   "OOOOO",
        "XRF_Box_Number":   "OOOOO",
        "Comment":          "OOOOO",
    },
    "qaqc": {
        "enabled": False,
        "cycle": 100,
        "blankPositions": [1],
        "stdPositions": [35, 85],
        "fdupEvery": 40,
    },
    "accuracy": {
        "setupWeightPct": 20,
        "warningWeightPct": 25,
        "goodFrom": 95,
        "fairFrom": 85,
    },
    "rules": {
        "fileName": "default", "sheetName": "default", "headers": "default",
        "fileVsData": "default", "required": "default", "format": "default",
        "codeList": "default", "duplicates": "default", "order": "default",
        "range": "default", "consistency": "default", "qaqc": "default",
    },
}

S = DEFAULT_SETTINGS

R_FILE_NAME = "File name standard"
R_SHEET_NAME = "Sheet name"
R_HEADERS = "Column headers"
R_FILE_VS_DATA = "File name vs data inside"
R_REQUIRED = "Required fields"
R_FORMAT = "Format / data type"
R_CODE_LIST = "Code lists"
R_DUPLICATES = "Duplicates"
R_ORDER = "Sequence order"
R_RANGE = "Range check"
R_CONSISTENCY = "Consistency"
R_QAQC = "QAQC insertion positions"

HEADLINE_RULES = [R_FILE_NAME, R_SHEET_NAME, R_HEADERS, R_FILE_VS_DATA]
SETUP_RULES = [R_FILE_NAME, R_SHEET_NAME, R_HEADERS, R_FILE_VS_DATA]
ALL_RULES = HEADLINE_RULES + [
    R_REQUIRED, R_FORMAT, R_CODE_LIST, R_DUPLICATES, R_ORDER,
    R_RANGE, R_CONSISTENCY, R_QAQC,
]
RULE_IDS = {
    R_FILE_NAME: "fileName", R_SHEET_NAME: "sheetName", R_HEADERS: "headers",
    R_FILE_VS_DATA: "fileVsData", R_REQUIRED: "required", R_FORMAT: "format",
    R_CODE_LIST: "codeList", R_DUPLICATES: "duplicates", R_ORDER: "order",
    R_RANGE: "range", R_CONSISTENCY: "consistency", R_QAQC: "qaqc",
}

TYPES = ["SOF", "SOC", "STD", "BLK", "DUP"]

# =====================================================
# HELPERS
# =====================================================

def normalize(text):
    return re.sub(r"[^A-Z0-9]", "", str(text).upper().strip())


def squeeze(v):
    return re.sub(r"\s+", "", v.upper())


def norm(v):
    return re.sub(r"[^A-Z0-9]", "", str("" if v is None else v).upper())


def is_blank(cell):
    return cell[0] is None or str(cell[0]).strip() == ""


def date_to_serial(y, m, d):
    try:
        return (date(y, m, d) - EXCEL_EPOCH).days
    except ValueError:
        return None


def format_serial(serial):
    d = date.fromordinal(EXCEL_EPOCH.toordinal() + int(serial // 1))
    return f"{d.day:02d}/{d.month:02d}/{d.year}"


def num_text(n):
    if isinstance(n, float) and n.is_integer():
        return str(int(n))
    return str(n)


def display(cell):
    v, is_date = cell
    if v is None:
        return ""
    if is_date and isinstance(v, (int, float)):
        return format_serial(v)
    if isinstance(v, (int, float)):
        return num_text(v)
    return str(v)


def to_number(cell):
    v = cell[0]
    if isinstance(v, (int, float)):
        return v
    if isinstance(v, str) and re.fullmatch(r"-?[0-9]+(\.[0-9]+)?", v.strip()):
        return float(v.strip())
    return None


def fmt_num(n):
    s = f"{n:.2f}".rstrip("0").rstrip(".")
    return "0" if s in ("", "-0") else s


def to_cell(v):
    if v is None:
        return (None, False)
    if isinstance(v, bool):
        return (str(v).upper(), False)
    if isinstance(v, datetime):
        return ((v.date() - EXCEL_EPOCH).days, True)
    if isinstance(v, date):
        return ((v - EXCEL_EPOCH).days, True)
    if isinstance(v, time):
        return (str(v), False)
    if isinstance(v, (int, float)):
        return (v, False)
    return (str(v), False)


def derive_initials(name):
    if not name:
        return ""
    words = re.split(r"[\s'_-]+", str(name).strip())
    return "".join(w[0].upper() for w in words if w)


def parse_7digit_date(raw):
    """Try interpretations of a 7-digit date. Returns (serial, note) or (None, None)."""
    if len(raw) != 7:
        return (None, None)
    # Interpretation 1: D-MM-YYYY  (single-digit day, e.g. 2122026 -> 2 Dec 2026)
    d, m, y = int(raw[0]), int(raw[1:3]), int(raw[3:7])
    s = date_to_serial(y, m, d)
    if s is not None:
        return (s, "D-MM-YYYY")
    # Interpretation 2: DD-M-YYYY  (single-digit month, e.g. 1322026 -> 13 Feb 2026)
    d, m, y = int(raw[0:2]), int(raw[2]), int(raw[3:7])
    s = date_to_serial(y, m, d)
    if s is not None:
        return (s, "DD-M-YYYY")
    return (None, None)


def parse_file_name(file_name):
    """Parse a sieving tracking sheet file name. Always returns a dict with
    standard / reason / date / permit / initials."""
    # ---- Strict match ----
    m = strict_file_name().match(file_name)
    if m:
        raw = m.group("date")
        serial = date_to_serial(int(raw[4:8]), int(raw[2:4]), int(raw[0:2]))
        if serial is None:
            return {
                "standard": False,
                "reason": f"“{file_name}” has an invalid date at the start (DDMMYYYY)",
                "date": None,
                "permit": m.group("permit"),
                "initials": m.group("initials").upper(),
            }
        return {
            "standard": True, "reason": "",
            "date": serial,
            "permit": m.group("permit"),
            "initials": m.group("initials").upper(),
        }

    # ---- Lenient match (7 or 8 digit date, flexible separators) ----
    m = LENIENT_FILE_NAME.match(file_name)
    if m:
        raw = m.group("date")
        serial = None
        note = ""
        if len(raw) == 8:
            serial = date_to_serial(
                int(raw[4:8]), int(raw[2:4]), int(raw[0:2])
            )
            if serial is None:
                note = f"invalid date “{raw}”"
        elif len(raw) == 7:
            serial, interp = parse_7digit_date(raw)
            note = f"7-digit date “{raw}” parsed as {interp}" if serial else f"invalid 7-digit date “{raw}”"
        reason = (
            f"“{file_name}” is close but not exact: use "
            f"{file_name_standard()} "
            f"(e.g. {file_name_example()})"
        )
        if note:
            reason = f"“{file_name}”: {note}; use standard format"
        return {
            "standard": False,
            "reason": reason,
            "date": serial,
            "permit": m.group("permit"),
            "initials": m.group("initials").upper(),
        }

    # ---- Fallback: still extract permit + optional initials ----
    m = FALLBACK_FILE_NAME.match(file_name)
    if m:
        return {
            "standard": False,
            "reason": (
                f"“{file_name}” does not follow the standard: "
                f"{file_name_standard()} "
                f"(e.g. {file_name_example()})"
            ),
            "date": None,
            "permit": m.group("permit") or "",
            "initials": (m.group("initials") or "").upper(),
        }

    return {
        "standard": False,
        "reason": (
            f"“{file_name}” does not follow the standard: "
            f"{file_name_standard()}"
        ),
        "date": None, "permit": "", "initials": "",
    }


def find_header_row(rows, max_rows=MAX_HEADER_SCAN_ROWS):
    for i, row in enumerate(rows[:max_rows]):
        vals = {norm(c[0]) for c in row}
        if "PERMIT" in vals and "SAMPLEID" in vals:
            return i
    return None


def load_settings(path):
    """Read the "sieving" part of a settings file exported from the web app; anything missing keeps its default."""
    with open(path, "r", encoding="utf-8") as f:
        raw = json.load(f)
    d = DEFAULT_SETTINGS
    raw = raw.get("sieving") if isinstance(raw, dict) else None
    if not isinstance(raw, dict):
        return d
    s = json.loads(json.dumps(d))
    number = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool)
    name = raw.get("fileName")
    if isinstance(name, dict):
        if isinstance(name.get("title"), str) and name["title"].strip():
            s["fileName"]["title"] = name["title"]
        if isinstance(name.get("permitPrefix"), str):
            s["fileName"]["permitPrefix"] = name["permitPrefix"]
    for key in ("sheetName", "lookupSheetName"):
        if isinstance(raw.get(key), str) and raw[key].strip():
            s[key] = raw[key]
    if number(raw.get("headerRow")):
        s["headerRow"] = max(1, int(round(raw["headerRow"])))
    if isinstance(raw.get("columns"), list):
        cols = []
        for c in raw["columns"]:
            if (isinstance(c, dict) and isinstance(c.get("key"), str) and isinstance(c.get("label"), str)
                    and all(x["key"] != c["key"] for x in cols)):
                cols.append({"key": c["key"], "label": c["label"]})
        s["columns"] = cols + [c for c in d["columns"] if all(x["key"] != c["key"] for x in cols)]
    if isinstance(raw.get("aliases"), dict):
        s["aliases"] = {k: [str(x) for x in v] for k, v in raw["aliases"].items() if isinstance(v, list)}
    if isinstance(raw.get("lists"), dict):
        for k, v in raw["lists"].items():
            if isinstance(v, list):
                s["lists"][k] = [str(x) for x in v]
    if isinstance(raw.get("limits"), dict):
        for k in s["limits"]:
            if number(raw["limits"].get(k)):
                s["limits"][k] = raw["limits"][k]
    if isinstance(raw.get("requirements"), dict):
        for k, v in raw["requirements"].items():
            if isinstance(v, str) and re.fullmatch(r"[RBOC]{5}", v):
                s["requirements"][k] = v
    q = raw.get("qaqc")
    if isinstance(q, dict):
        if isinstance(q.get("enabled"), bool):
            s["qaqc"]["enabled"] = q["enabled"]
        if number(q.get("cycle")):
            s["qaqc"]["cycle"] = max(1, int(round(q["cycle"])))
        if number(q.get("fdupEvery")):
            s["qaqc"]["fdupEvery"] = max(0, int(round(q["fdupEvery"])))
        for k in ("blankPositions", "stdPositions"):
            if isinstance(q.get(k), list):
                s["qaqc"][k] = [x for x in q[k] if number(x)]
    if isinstance(raw.get("accuracy"), dict):
        for k in s["accuracy"]:
            if number(raw["accuracy"].get(k)):
                s["accuracy"][k] = min(100, max(0, raw["accuracy"][k]))
    if isinstance(raw.get("rules"), dict):
        for k, v in raw["rules"].items():
            if k in s["rules"] and v in ("default", "error", "warning", "off"):
                s["rules"][k] = v
    return s


def find_settings(folder):
    for candidate in (Path(folder) / SETTINGS_FILE_NAME, Path(__file__).resolve().parent / SETTINGS_FILE_NAME):
        if candidate.exists():
            print(f"Settings: {candidate}")
            return load_settings(candidate)
    print("Settings: built-in defaults (no validation_settings.json found)")
    return DEFAULT_SETTINGS


def apply_mode(rule, severity):
    mode = S["rules"].get(RULE_IDS.get(rule, ""), "default")
    if mode == "off":
        return None
    return severity if mode == "default" else mode


def most_common(values):
    counts = {}
    best, best_n = "", 0
    for v in values:
        if v == "":
            continue
        counts[v] = counts.get(v, 0) + 1
        if counts[v] > best_n:
            best, best_n = v, counts[v]
    return best


def label_of(key):
    for c in S["columns"]:
        if c["key"] == key:
            return c["label"]
    return key


def digits(n):
    return len(str(int(abs(n))))


# =====================================================
# LOOK UP EXTRACTION
# =====================================================

def _extract_lookup_from_rows(rows):
    """Dynamically find the header row (contains 'Technician') and read the lists."""
    lists = {"Technician": [], "Field_Geologist": [], "Permit": [], "Sample_Type": []}
    start = 0
    for i, row in enumerate(rows[:20]):
        a = str(row[0][0]).lower() if row and row[0][0] else ""
        c = str(row[2][0]).lower() if len(row) > 2 and row[2][0] else ""
        if "tech" in a or "geolog" in c:
            start = i + 1
            break
    for row in rows[start:]:
        vals = [str(c[0]).strip() if c[0] is not None else "" for c in row]
        if len(vals) > 0 and vals[0] and vals[0].lower() not in ("technicians", "technician"):
            lists["Technician"].append(vals[0])
        if len(vals) > 2 and vals[2] and vals[2].lower() not in ("geologist", "geologists"):
            lists["Field_Geologist"].append(vals[2])
        if len(vals) > 4 and vals[4] and vals[4].lower() != "permit":
            lists["Permit"].append(vals[4])
        if len(vals) > 6 and vals[6] and vals[6].lower() not in ("sample type", "sampletype"):
            lists["Sample_Type"].append(vals[6])
    return {k: [v for v in vals if v] for k, vals in lists.items()}


# =====================================================
# VALIDATION ENGINE
# =====================================================

def make_issue(excel_row, column, severity, rule, message, value=""):
    return {
        "row": excel_row, "column": column, "severity": severity,
        "rule": rule, "message": message, "value": value,
    }


def empty_result(file_name, sheet_name):
    return {
        "file": file_name, "sheet": sheet_name,
        "permit": "", "geologist": "", "date": "",
        "row_count": 0, "rows_with_errors": 0,
        "errors": 0, "warnings": 0,
        "cells_checked": 0, "cells_with_errors": 0, "cells_with_warnings": 0,
        "setup_checks": 0, "setup_lost": 0, "header_units": 1,
        "setup_score": None, "data_score": None, "accuracy": None,
        "checks": [], "file_issues": [], "rows": [],
    }


class Row:
    def __init__(self, excel_row, raw, col_index):
        self.raw = raw
        self.col_index = col_index
        type_text = self.text("Sample_Type")
        self.type = next((t for t in TYPES if t.upper() == type_text.upper()), None)
        self.res = {
            "row": excel_row,
            "sample": self.text("SampleID"),
            "type": type_text,
            "errors": 0, "warnings": 0, "issues": [],
            "values": {c["label"]: self.text(c["key"]) for c in S["columns"]},
            "checked": [
                c["label"] for c in S["columns"]
                if self._counts(c["key"])
            ],
        }

    def _counts(self, col):
        if col not in self.col_index:
            return False
        if col == "Sample_Type" or not is_blank(self.get(col)):
            return True
        rule = S["requirements"].get(col)
        if not rule or self.type is None:
            return False
        idx = TYPES.index(self.type) if self.type in TYPES else -1
        if idx < 0:
            return False
        return rule[idx] in ("R", "C")

    def get(self, col):
        i = self.col_index.get(col)
        if i is None or i >= len(self.raw):
            return (None, False)
        return self.raw[i]

    def text(self, col):
        return display(self.get(col)).strip()

    def num(self, col):
        return to_number(self.get(col))

    def add(self, column, severity, rule, message):
        severity = apply_mode(rule, severity)
        if severity is None:
            return
        label = label_of(column) if column else None
        if column and label != column:
            message = message.replace(column, label)
        self.res["issues"].append(make_issue(
            self.res["row"], label, severity, rule, message,
            display(self.get(column)) if column else "",
        ))


def validate_sheet(file_name, parsed, sheet_name, rows_in, header_idx, today, lookup_lists):
    result = empty_result(file_name, sheet_name)
    sample_ids = {}
    columns = S["columns"]
    keys = [c["key"] for c in columns]
    L = S["limits"]
    lists = dict(S["lists"])
    if lookup_lists:
        for k in ("Technician", "Field_Geologist", "Permit", "Sample_Type"):
            if lookup_lists.get(k):
                lists[k] = lookup_lists[k]

    def file_issue(severity, rule, message, value=""):
        severity = apply_mode(rule, severity)
        if severity is not None:
            result["file_issues"].append(
                make_issue(None, None, severity, rule, message, value)
            )

    # 1. File name standard
    if not parsed["standard"]:
        file_issue("error", R_FILE_NAME, parsed["reason"], file_name)

    # 2. Sheet name
    if sheet_name != S["sheetName"]:
        file_issue(
            "error", R_SHEET_NAME,
            f"The sheet holding the data is named “{sheet_name}”; "
            f"it must be named “{S['sheetName']}”",
            sheet_name,
        )

    # 3. Header row and column names
    if header_idx + 1 != S["headerRow"]:
        file_issue(
            "error", R_HEADERS,
            f"Column names are in row {header_idx + 1}; "
            f"they must be in row {S['headerRow']}",
        )
    raw_names = ["" if c[0] is None else str(display(c)) for c in rows_in[header_idx]]
    actual = [v.strip() for v in raw_names]
    while actual and actual[-1] == "":
        actual.pop()

    def matches(col, found):
        if found == "":
            return False
        if norm(found) == norm(col["label"]):
            return True
        aliases = S["aliases"].get(col["label"], [])
        return any(norm(found) == norm(a) for a in aliases)

    def at(i):
        return actual[i] if i < len(actual) else ""

    positional = 0
    for i, col in enumerate(columns):
        name = col["label"]
        found = at(i)
        if not matches(col, found):
            letter = get_column_letter(i + 1)
            file_issue(
                "error", R_HEADERS,
                f"Column {letter}: “{name}” is missing" if found == ""
                else f"Column {letter}: found “{found}”, expected “{name}”",
                found,
            )
        elif raw_names[i] != found:
            file_issue(
                "error", R_HEADERS,
                f"Column {get_column_letter(i + 1)}: “{name}” has leading or trailing spaces",
                raw_names[i],
            )
        if matches(col, found):
            positional += 1
    for i in range(len(columns), len(actual)):
        if actual[i] != "":
            file_issue(
                "error", R_HEADERS,
                f"Column {get_column_letter(i + 1)}: unexpected extra column “{actual[i]}”",
                actual[i],
            )

    col_index = {}
    if positional >= math.ceil(len(columns) * 0.6):
        for i, col in enumerate(columns):
            if at(i) != "":
                col_index[col["key"]] = i
    else:
        used = set()
        for col in columns:
            for i, found in enumerate(actual):
                if i not in used and matches(col, found):
                    used.add(i)
                    col_index[col["key"]] = i
                    break

    # ---- Data rows ----
    rows = []
    for r in range(header_idx + 1, len(rows_in)):
        row = Row(r + 1, rows_in[r], col_index)
        # skip fully empty rows
        if all(is_blank(row.get(c)) for c in keys):
            continue
        # skip repeated header rows (e.g. multiple tables pasted below each other)
        if norm(row.text("SampleID")) == "SAMPLEID":
            continue
        rows.append(row)

    # ---- File name vs data inside ----
    data_permits = [r.text("Permit") for r in rows if r.text("Permit")]
    most_permit = most_common(data_permits)
    if parsed["permit"] and most_permit and parsed["permit"] != most_permit:
        file_issue(
            "error", R_FILE_VS_DATA,
            f"File name says permit {parsed['permit']}, the sheet says {most_permit}",
            most_permit,
        )

    data_geos = [r.text("Field_Geologist") for r in rows if r.text("Field_Geologist")]
    most_geo = most_common(data_geos)
    if parsed["initials"] and most_geo:
        derived = derive_initials(most_geo)
        # a name of three or more words may also be shortened to its first and last initials (JKN or JN)
        if derived and parsed["initials"] not in (derived, derived[0] + derived[-1]):
            file_issue(
                "error", R_FILE_VS_DATA,
                f"File name says initials {parsed['initials']}, "
                f"the sheet says {most_geo} (initials {derived})",
                most_geo,
            )

    # Extract sheet dates (real Excel dates only)
    data_dates = []
    for r in rows:
        cell = r.get("Date")
        if cell[1] and isinstance(cell[0], (int, float)):
            data_dates.append(int(cell[0] // 1))

    if parsed["date"] is not None and data_dates:
        most_date_str = most_common([format_serial(d) for d in data_dates])
        sheet_serial = None
        for d in data_dates:
            if format_serial(d) == most_date_str:
                sheet_serial = d
                break
        if sheet_serial is not None and parsed["date"] != sheet_serial:
            file_issue(
                "error", R_FILE_VS_DATA,
                f"File name says {format_serial(parsed['date'])}, "
                f"the sheet says {format_serial(sheet_serial)}",
                format_serial(sheet_serial),
            )

    result["permit"] = most_permit
    result["geologist"] = most_geo
    if data_dates:
        result["date"] = most_common([format_serial(d) for d in data_dates])

    # ---- Per-row validation ----
    last_sample_id = None
    seen_sample = {}
    seen_date = {}

    for i, row in enumerate(rows):
        rtype = row.type
        type_text = row.text("Sample_Type")
        add = row.add
        excel_row = row.res["row"]

        if "Sample_Type" in col_index:
            if type_text == "":
                add("Sample_Type", "error", R_REQUIRED, "Sample Type is required")
            elif rtype is None:
                add(
                    "Sample_Type", "error", R_CODE_LIST,
                    f"“{type_text}” is not an allowed Sample Type ({', '.join(TYPES)})",
                )
            elif rtype != type_text:
                add(
                    "Sample_Type", "error", R_CODE_LIST,
                    f"“{type_text}” must be written exactly “{rtype}”",
                )

        type_idx = TYPES.index(rtype) if rtype else -1
        if type_idx >= 0:
            for col in keys:
                rule = S["requirements"].get(col)
                if not rule or col not in col_index:
                    continue
                rule = rule[type_idx]
                blank = is_blank(row.get(col))
                if blank and rule in ("R", "C"):
                    add(col, "error", R_REQUIRED, f"{col} is required for {rtype}")
                if not blank and rule == "B":
                    add(col, "error", R_REQUIRED, f"{col} must be blank for {rtype}")

        # Trailing spaces
        for col in keys:
            if col == "Comment":
                continue
            v = row.get(col)[0]
            if isinstance(v, str) and v.strip() != "" and v != v.strip():
                add(col, "error", R_FORMAT, f"{col} has leading or trailing spaces")

        def int_col(col):
            cell = row.get(col)
            if is_blank(cell):
                return None
            n = to_number(cell)
            if n is None or cell[1]:
                add(col, "error", R_FORMAT, f"{col} must be a whole number")
                return None
            if n != int(n) or n <= 0:
                add(col, "error", R_FORMAT, f"{col} must be a whole number greater than 0")
                return None
            return int(n)

        def dec_col(col):
            cell = row.get(col)
            if is_blank(cell):
                return None
            n = to_number(cell)
            if n is None or cell[1]:
                add(col, "error", R_FORMAT, f"{col} must be a number")
                return None
            return n

        # Permit
        permit = int_col("Permit")
        if permit is not None:
            if str(permit) not in [str(p) for p in lists.get("Permit", [])]:
                add("Permit", "error", R_CODE_LIST, f"Permit {permit} is not in the permit list")
            if most_permit and str(permit) != most_permit:
                add("Permit", "error", R_CONSISTENCY,
                    f"Permit {permit} differs from the rest of the sheet ({most_permit})")

        # SampleID
        sample_text = row.text("SampleID")
        if sample_text != "":
            if not re.fullmatch(r"[0-9]{%d}" % L["sampleIdDigits"], sample_text):
                add("SampleID", "error", R_FORMAT,
                    f"SampleID “{sample_text}” must be a {L['sampleIdDigits']}-digit number")
            else:
                n = int(sample_text)
                first = seen_sample.get(sample_text)
                if first is not None:
                    add("SampleID", "error", R_DUPLICATES,
                        f"SampleID {sample_text} already used in row {first}")
                else:
                    seen_sample[sample_text] = excel_row
                sample_ids.setdefault(sample_text, []).append(row.res)
                if last_sample_id is not None and n != last_sample_id + 1 and first is None:
                    add("SampleID", "warning", R_ORDER,
                        f"SampleID jumps from {last_sample_id} to {n}; explain the gap")
                last_sample_id = n

        # Sieved Status
        status = row.text("Sieved_Status")
        if status != "" and status not in lists.get("Sieved_Status", []):
            add("Sieved_Status", "error", R_CODE_LIST,
                "Sieved Status “%s” must be %s" % (
                    status, " or ".join(f"“{v}”" for v in lists.get("Sieved_Status", []))))

        # Technician
        tech = row.text("Technician")
        if tech != "" and tech not in lists.get("Technician", []):
            add("Technician", "error", R_CODE_LIST,
                f"Technician “{tech}” is not in the technician list")

        # Field Geologist
        geo = row.text("Field_Geologist")
        if geo != "" and geo not in lists.get("Field_Geologist", []):
            add("Field_Geologist", "error", R_CODE_LIST,
                f"Field Geologist “{geo}” is not in the geologist list")

        # Sieving Duration
        duration = dec_col("Sieving_Duration")
        if duration is not None:
            if duration < L["durationMin"] or duration > L["durationMax"]:
                add("Sieving_Duration", "warning", R_RANGE,
                    f"Sieving Duration {fmt_num(duration)} is outside the "
                    f"{L['durationMin']}–{L['durationMax']} range")

        # XRF Weight
        xrf = dec_col("XRF_Weight")
        if xrf is not None:
            if xrf <= 0:
                add("XRF_Weight", "error", R_FORMAT, "XRF Weight must be greater than 0")
            elif xrf < L["xrfWeightMin"] or xrf > L["xrfWeightMax"]:
                add("XRF_Weight", "warning", R_RANGE,
                    f"XRF Weight {fmt_num(xrf)} is outside the "
                    f"{L['xrfWeightMin']}–{L['xrfWeightMax']} range")

        # Sample Weight (g)
        sw = dec_col("Sample_Weight_g")
        if sw is not None:
            if sw <= 0:
                add("Sample_Weight_g", "error", R_FORMAT,
                    "Sample Weight (g) must be greater than 0")
            elif sw < L["sampleWeightMin"] or sw > L["sampleWeightMax"]:
                add("Sample_Weight_g", "warning", R_RANGE,
                    f"Sample Weight {fmt_num(sw)} g is outside the "
                    f"{L['sampleWeightMin']}–{L['sampleWeightMax']} g range")

        # Date
        date_cell = row.get("Date")
        sdate = None
        if not is_blank(date_cell):
            if not date_cell[1] or not isinstance(date_cell[0], (int, float)):
                add("Date", "error", R_FORMAT,
                    "Date must be a real Excel date (dd/mm/yyyy), not text")
            else:
                sdate = int(date_cell[0] // 1)
                if sdate > today:
                    add("Date", "error", R_RANGE,
                        f"Date {format_serial(sdate)} is in the future")
                else:
                    years_diff = (date.fromordinal(EXCEL_EPOCH.toordinal() + today)
                                  - date.fromordinal(EXCEL_EPOCH.toordinal() + sdate)).days / 365.25
                    if years_diff > L["dateSanityYears"]:
                        add("Date", "warning", R_RANGE,
                            f"Date {format_serial(sdate)} is {years_diff:.1f} years old "
                            f"({L['dateSanityYears']} year sanity limit) — check the year")
                seen_date.setdefault(sdate, []).append(excel_row)

        # QAQC (optional)
        if S["qaqc"].get("enabled") and sample_text.isdigit():
            n = int(sample_text)
            q = S["qaqc"]
            pos = n % q["cycle"]
            if rtype is not None:
                if pos in q["blankPositions"] and rtype != "BLK":
                    add("Sample_Type", "warning", R_QAQC,
                        f"SampleID {n} is position {pos}: a Blank is expected, found {rtype}")
                if pos in q["stdPositions"] and rtype != "STD":
                    add("Sample_Type", "warning", R_QAQC,
                        f"SampleID {n} is position {pos}: a STD is expected, found {rtype}")
                if q["fdupEvery"] > 0 and n % q["fdupEvery"] == 0 and rtype != "DUP":
                    add("Sample_Type", "warning", R_QAQC,
                        f"SampleID {n} is a multiple of {q['fdupEvery']}: "
                        f"a DUP is expected, found {rtype}")

    # Batch consistency: dates should be the same across the sheet
    if len(seen_date) > 1:
        most_date_serial = max(seen_date.items(), key=lambda kv: len(kv[1]))[0]
        for row in rows:
            cell = row.get("Date")
            if cell[1] and isinstance(cell[0], (int, float)):
                sd = int(cell[0] // 1)
                if sd != most_date_serial:
                    row.add("Date", "error", R_CONSISTENCY,
                            f"Date {format_serial(sd)} differs from the rest of the sheet "
                            f"({format_serial(most_date_serial)})")

    # Batch consistency: Field Geologist should be constant
    if most_geo:
        for row in rows:
            g = row.text("Field_Geologist")
            if g != "" and g != most_geo:
                row.add("Field_Geologist", "error", R_CONSISTENCY,
                        f"Field Geologist “{g}” differs from the rest of the sheet (“{most_geo}”)")

    result["rows"] = [r.res for r in rows]
    result["header_units"] = len(columns) + 1
    return result, sample_ids


def to_pct(share):
    return math.floor(share * 10000 + 0.5) / 100


def scores(setup_checks, setup_lost, cells_checked, cells_with_errors, cells_with_warnings):
    warning = S["accuracy"]["warningWeightPct"] / 100
    weight = S["accuracy"]["setupWeightPct"] / 100
    setup = None if setup_checks == 0 else 1 - setup_lost / setup_checks
    data = None if cells_checked == 0 else (
        1 - (cells_with_errors + warning * cells_with_warnings) / cells_checked
    )
    if setup is None:
        both = data
    elif data is None:
        both = setup
    else:
        both = weight * setup + (1 - weight) * data
    return {
        "setup_score": None if setup is None else to_pct(setup),
        "data_score": None if data is None else to_pct(data),
        "accuracy": None if both is None else to_pct(both),
    }


def totals(results):
    def total(key):
        return sum(r[key] for r in results)
    out = {
        "files": len({r["file"] for r in results}),
        "sheets": len(results),
        "rows": total("row_count"),
        "rows_with_errors": total("rows_with_errors"),
        "errors": total("errors"),
        "warnings": total("warnings"),
    }
    out.update(scores(
        total("setup_checks"), total("setup_lost"),
        total("cells_checked"), total("cells_with_errors"), total("cells_with_warnings"),
    ))
    return out


def by_geologist(results):
    groups = {}
    for r in results:
        groups.setdefault(r["geologist"] or "—", []).append(r)
    return [dict(totals(groups[name]), geologist=name) for name in sorted(groups)]


def rating(accuracy):
    a = S["accuracy"]
    return "good" if accuracy >= a["goodFrom"] else (
        "fair" if accuracy >= a["fairFrom"] else "poor"
    )


def accuracy_note():
    a = S["accuracy"]
    return (
        f"Accuracy = {num_text(a['setupWeightPct'])}% file setup "
        f"(file name, sheet name, column names, file name vs data) + "
        f"{num_text(100 - a['setupWeightPct'])}% data "
        f"(cells filled in or required that have no error). "
        f"A warning costs {num_text(a['warningWeightPct'])}% of an error."
    )


def plural(n, word):
    return f"{n} {word}{'' if n == 1 else 's'}"


def finalize(result):
    cells_checked = error_cells = warning_cells = 0
    errors = warnings = rows_with_errors = 0
    groups = {}

    def group(rule):
        return groups.setdefault(rule, {
            "errors": 0, "warnings": 0, "rows": set(), "columns": {}, "messages": [],
        })

    for issue in result["file_issues"]:
        g = group(issue["rule"])
        if issue["severity"] == "error":
            g["errors"] += 1
            errors += 1
        else:
            g["warnings"] += 1
            warnings += 1
        g["messages"].append(issue["message"])

    for row in result["rows"]:
        row["errors"] = sum(1 for i in row["issues"] if i["severity"] == "error")
        row["warnings"] = len(row["issues"]) - row["errors"]
        errors += row["errors"]
        warnings += row["warnings"]
        if row["errors"] > 0:
            rows_with_errors += 1
        cells = {}
        for issue in row["issues"]:
            g = group(issue["rule"])
            if issue["severity"] == "error":
                g["errors"] += 1
            else:
                g["warnings"] += 1
            g["rows"].add(row["row"])
            if issue["column"]:
                g["columns"][issue["column"]] = g["columns"].get(issue["column"], 0) + 1
            key = issue["column"] or ""
            if issue["severity"] == "error" or key not in cells:
                cells[key] = issue["severity"]
        cells_checked += len(set(row["checked"]) | set(cells))
        error_cells += sum(1 for v in cells.values() if v == "error")
        warning_cells += sum(1 for v in cells.values() if v != "error")

    warning_cost = S["accuracy"]["warningWeightPct"] / 100
    setup_checks = 0
    setup_lost = 0
    for rule in SETUP_RULES:
        if apply_mode(rule, "error") is None:
            continue
        setup_checks += 1
        g = groups.get(rule)
        if not g:
            continue
        if rule == R_HEADERS:
            setup_lost += min(
                1, (g["errors"] + warning_cost * g["warnings"]) / result["header_units"]
            )
        else:
            setup_lost += 1 if g["errors"] > 0 else warning_cost

    result["row_count"] = len(result["rows"])
    result["errors"] = errors
    result["warnings"] = warnings
    result["rows_with_errors"] = rows_with_errors
    result["cells_checked"] = cells_checked
    result["cells_with_errors"] = error_cells
    result["cells_with_warnings"] = warning_cells
    result["setup_checks"] = setup_checks
    result["setup_lost"] = setup_lost
    result.update(scores(setup_checks, setup_lost, cells_checked, error_cells, warning_cells))

    def describe(rule):
        g = groups.get(rule)
        if not g:
            return ("pass", f"{rule}: OK")
        parts = []
        if g["errors"] > 0:
            parts.append(plural(g["errors"], "error"))
        if g["warnings"] > 0:
            parts.append(plural(g["warnings"], "warning"))
        text = f"{rule}: {', '.join(parts)}"
        if g["rows"]:
            text += f" in {plural(len(g['rows']), 'row')}"
        cols = sorted(g["columns"].items(), key=lambda kv: -kv[1])
        if cols:
            text += " (" + ", ".join(
                f"{c} {n}" for c, n in cols[:6]
            ) + (", …" if len(cols) > 6 else "") + ")"
        if g["messages"]:
            more = f"; +{len(g['messages']) - 4} more" if len(g["messages"]) > 4 else ""
            text += " — " + "; ".join(g["messages"][:4]) + more
        return ("fail" if g["errors"] > 0 else "warn", text)

    checks = [
        describe(rule) for rule in HEADLINE_RULES
        if result["rows"] or rule in groups
    ]
    other_issues = False
    for rule in ALL_RULES:
        if rule not in HEADLINE_RULES and rule in groups:
            checks.append(describe(rule))
            other_issues = True
    if not other_issues and result["rows"]:
        checks.append(("pass", "All other sieving checks: OK"))
    if not result["rows"]:
        checks.append(("warn", "No data rows found under the column names"))
    result["checks"] = checks
    return result


def read_workbook_cells(file_path):
    sheets = []
    wb = load_workbook(file_path, read_only=True, data_only=True)
    try:
        for name in wb.sheetnames:
            ws = wb[name]
            rows = [
                [to_cell(v) for v in row[:80]]
                for row in ws.iter_rows(values_only=True)
            ]
            sheets.append((name, rows))
    finally:
        wb.close()
    return sheets


def validate_workbooks(workbooks, today=None):
    if today is None:
        today = (date.today() - EXCEL_EPOCH).days
    drafts = []

    for file_name, sheets in workbooks:
        parsed = parse_file_name(file_name)

        lookup_lists = None
        for sheet_name, rows in sheets:
            if sheet_name == S["lookupSheetName"]:
                lookup_lists = _extract_lookup_from_rows(rows)
                break

        found = False
        for sheet_name, rows in sheets:
            if sheet_name == S["lookupSheetName"]:
                continue
            header_idx = find_header_row(rows)
            if header_idx is None:
                continue
            found = True
            drafts.append(validate_sheet(
                file_name, parsed, sheet_name, rows, header_idx, today, lookup_lists
            ))

        if not found:
            result = empty_result(file_name, "—")
            if not parsed["standard"]:
                result["file_issues"].append(make_issue(
                    None, None, "error", R_FILE_NAME, parsed["reason"], file_name
                ))
            result["file_issues"].append(make_issue(
                None, None, "error", R_HEADERS,
                "No sheet with the Permit and SampleID column names was found in this file",
            ))
            result["file_issues"].append(make_issue(
                None, None, "error", R_SHEET_NAME,
                f"No sheet holding data; the data sheet must be named “{S['sheetName']}”",
                ", ".join(name for name, _ in sheets),
            ))
            drafts.append((result, {}))

    # Cross-file SampleID uniqueness (with row-level detail)
    seen = {}
    for result, sample_ids in drafts:
        for sample_id, rows in sample_ids.items():
            seen.setdefault(sample_id, []).append((result, rows))

    for sample_id, places in seen.items():
        if len(places) < 2:
            continue
        # Flat list of every occurrence: (file, sheet, excel_row)
        occurrences = []
        for result, rows in places:
            for row in rows:
                occurrences.append((result["file"], result["sheet"], row["row"]))
        if len(occurrences) < 2:
            continue

        # For each sheet that holds this SampleID, list the OTHER occurrences
        for result, rows in places:
            this_locs = {(result["file"], result["sheet"], row["row"]) for row in rows}
            others = [
                f"{f} / {s} / row {n}"
                for (f, s, n) in occurrences
                if (f, s, n) not in this_locs
            ]
            if not others:
                continue
            if len(others) > 5:
                others_text = ", ".join(others[:5]) + f", … (+{len(others) - 5} more)"
            else:
                others_text = ", ".join(others)
            severity = apply_mode(R_DUPLICATES, "error")
            if severity is None:
                continue
            for row in rows:
                row["issues"].append(make_issue(
                    row["row"], label_of("SampleID"), severity, R_DUPLICATES,
                    f"SampleID {sample_id} is also used in {others_text}", sample_id,
                ))

    return [finalize(result) for result, _ in drafts]


# =====================================================
# REPORT WRITER
# =====================================================

C_PRIMARY, C_ON_PRIMARY, C_ON_PRIMARY_MUTED = "1F4A33", "FFFFFF", "C9D8CE"
C_CREAM, C_BAND, C_BORDER, C_TEXT, C_MUTED = "F8F5EE", "EDE8DC", "DAD4C5", "22302A", "6B6F63"
TONES = {
    "error": ("F6D5D2", "9B1C1C"),
    "warning": ("FBEFC9", "7A5200"),
    "ok": ("D5EBDC", "1F6B3B"),
}
MARK = {"pass": "✔", "warn": "!", "fail": "✖"}
MARK_TONE = {"pass": "ok", "warn": "warning", "fail": "error"}


def _solid(color):
    return PatternFill("solid", start_color=color)


def _accuracy_tone(accuracy):
    return TONES[{"good": "ok", "fair": "warning", "poor": "error"}[rating(accuracy)]]


def _score(ws, row, column, value, bold=False):
    cell = ws.cell(row, column, "n/a" if value is None else value / 100)
    cell.number_format = "0.00%"
    if value is not None:
        tone = _accuracy_tone(value)
        if bold:
            _pill(cell, tone)
        else:
            cell.font = Font(color=tone[1])


def _line_count(text, width):
    return sum(max(1, math.ceil(len(line) / width)) for line in str(text).split("\n"))


def _banner(ws, title, subtitle, columns):
    for r, text in ((1, title), (2, subtitle)):
        for c in range(1, columns + 1):
            ws.cell(r, c).fill = _solid(C_PRIMARY)
        cell = ws.cell(r, 1, text)
        cell.font = (
            Font(bold=True, size=18, color=C_ON_PRIMARY) if r == 1
            else Font(size=10, color=C_ON_PRIMARY_MUTED)
        )
        cell.alignment = Alignment(vertical="center", indent=1)
        ws.row_dimensions[r].height = 34 if r == 1 else 20
    ws.sheet_view.showGridLines = False


def _header(ws, row, names):
    for i, name in enumerate(names, start=1):
        cell = ws.cell(row, i, name.upper())
        cell.font = Font(bold=True, size=9, color=C_MUTED)
        cell.fill = _solid(C_BAND)
        cell.alignment = Alignment(vertical="center", wrap_text=True, indent=1 if i == 1 else 0)
        cell.border = Border(bottom=Side(style="medium", color=C_PRIMARY))
    ws.row_dimensions[row].height = 24


def _body(ws, row, columns, wrap, striped):
    for c in range(1, columns + 1):
        cell = ws.cell(row, c)
        cell.alignment = Alignment(vertical="top", horizontal="left",
                                   wrap_text=(c == wrap), indent=1 if c == 1 else 0)
        cell.border = Border(bottom=Side(style="thin", color=C_BORDER))
        if cell.font is None or not cell.font.b:
            cell.font = Font(color=C_TEXT)
        if striped and cell.fill.fill_type is None:
            cell.fill = _solid(C_CREAM)


def _pill(cell, tone):
    if tone:
        cell.fill = _solid(tone[0])
        cell.font = Font(bold=True, color=tone[1])


def _checks_cell(checks):
    plain = "\n".join(f"{MARK[s]}  {text}" for s, text in checks)
    try:
        from openpyxl.cell.rich_text import CellRichText, TextBlock
        from openpyxl.cell.text import InlineFont
    except ImportError:
        return plain
    parts = []
    for n, (status, text) in enumerate(checks):
        parts.append(TextBlock(InlineFont(b=True, color=TONES[MARK_TONE[status]][1]),
                               f"{MARK[status]}  "))
        parts.append(TextBlock(InlineFont(color=C_TEXT),
                               text + ("\n" if n < len(checks) - 1 else "")))
    return CellRichText(*parts)

# =====================================================
# BATCH-WIDE DUPLICATE SAMPLEID EXTRACTION
# =====================================================

def collect_duplicate_sample_ids(results):
    """Return {SampleID: [ {file, sheet, excel_row, type}, ... ]} for IDs used >1 time."""
    by_sample = {}
    for r in results:
        for row in r["rows"]:
            sid = str(row.get("sample", "")).strip()
            if sid and sid.isdigit():
                by_sample.setdefault(sid, []).append({
                    "file": r["file"],
                    "sheet": r["sheet"],
                    "excel_row": row["row"],
                    "type": row.get("type", ""),
                })
    return {sid: places for sid, places in by_sample.items() if len(places) > 1}


def count_duplicate_sample_ids(results):
    """Total unique SampleIDs appearing more than once across the whole batch."""
    return len(collect_duplicate_sample_ids(results))


def write_duplicates_sheet(wb, results):
    """Add a batch-wide 'Duplicate SampleIDs' sheet: one row per duplicated SampleID."""
    duplicates = collect_duplicate_sample_ids(results)
    if not duplicates:
        return

    ws = wb.create_sheet("Duplicate SampleIDs")
    ws.sheet_properties.tabColor = TONES["error"][1]
    widths = [14, 10, 9, 13, 140]
    for i, w in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(i)].width = w

    total_rows = sum(len(v) for v in duplicates.values())
    files_hit = {p["file"] for v in duplicates.values() for p in v}
    cross_file = sum(1 for v in duplicates.values() if len({p["file"] for p in v}) > 1)
    same_sheet = sum(
        1 for v in duplicates.values()
        if len({p["file"] for p in v}) == 1 and len({p["sheet"] for p in v}) == 1
    )
    same_file = len(duplicates) - cross_file - same_sheet

    _banner(
        ws, "Duplicate SampleIDs — batch wide",
        f"{len(duplicates)} unique SampleID(s) duplicated  ·  {total_rows} rows involved  ·  "
        f"{cross_file} cross-file  ·  {same_file} same-file  ·  {same_sheet} same-sheet  ·  "
        f"affecting {len(files_hit)} file(s)",
        len(widths),
    )
    _header(ws, 3, ["SampleID", "Times used", "Files", "Scope",
                    "Where used  (file → sheet → Excel row → type)"])

    items = sorted(duplicates.items(), key=lambda kv: (-len(kv[1]), kv[0]))

    row_num = 4
    for sid, places in items:
        files = {p["file"] for p in places}
        sheets = {(p["file"], p["sheet"]) for p in places}
        if len(files) > 1:
            scope = "Cross file"
            tone = TONES["error"]
        elif len(sheets) > 1:
            scope = "Same file"
            tone = TONES["warning"]
        else:
            scope = "Same sheet"
            tone = TONES["warning"]

        places_sorted = sorted(places, key=lambda x: (x["file"], x["excel_row"]))
        where_text = "\n".join(
            f"{p['file']} → {p['sheet']} → row {p['excel_row']}"
            + (f"  ({p['type']})" if p.get("type") else "")
            for p in places_sorted
        )

        values = [sid, len(places), len(files), scope, where_text]
        for c, v in enumerate(values, start=1):
            ws.cell(row_num, c, v)

        ws.cell(row_num, 1).font = Font(bold=True, color=C_TEXT)
        ws.cell(row_num, 1).alignment = Alignment(horizontal="left", indent=1)
        _pill(ws.cell(row_num, 2), TONES["error"])
        ws.cell(row_num, 3).alignment = Alignment(horizontal="center")
        ws.cell(row_num, 4).font = Font(bold=True, color=tone[1])
        _body(ws, row_num, len(widths), 5, row_num % 2 == 1)
        ws.row_dimensions[row_num].height = max(
            20, 15 * _line_count(where_text, 140) + 4
        )
        row_num += 1

    ws.freeze_panes = "A4"
    ws.sheet_view.zoomScale = 90

def write_validation_report(results, report_file):
    wb = Workbook()
    t = totals(results)
    files, rows_total, rows_bad = t["files"], t["rows"], t["rows_with_errors"]
    errors, warnings = t["errors"], t["warnings"]
    stamp = datetime.now().strftime("%d/%m/%Y %H:%M")

    # ---- Summary ----
    ws = wb.active
    ws.title = "Summary"
    ws.sheet_properties.tabColor = C_PRIMARY
    widths = [48, 14, 8, 22, 12, 10, 11, 10, 11, 11, 11, 11, 120]
    for i, width in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(i)].width = width
    _banner(
        ws, "Sieving Tracking Sheet Validation Report",
        f"Generated {stamp}  ·  {files} file(s)  ·  {len(results)} sheet(s)",
        len(widths),
    )
    dup_ids = count_duplicate_sample_ids(results)

    tiles = [
        ("Files", files, None),
        ("Sheets", len(results), None),
        ("Rows", rows_total, None),
        ("Rows with errors", rows_bad, TONES["error"] if rows_bad else None),
        ("Errors", errors, TONES["error"] if errors else None),
        ("Warnings", warnings, TONES["warning"] if warnings else None),
        ("Duplicate SampleIDs", dup_ids, TONES["error"] if dup_ids else None),
    ] + [
        (label, "n/a" if value is None else value / 100,
         None if value is None else _accuracy_tone(value))
        for label, value in (
            ("File setup", t["setup_score"]),
            ("Data", t["data_score"]),
            ("Overall accuracy", t["accuracy"]),
        )
    ]
    for i, (label, value, tone) in enumerate(tiles, start=1):
        top = ws.cell(4, i, label.upper())
        top.font = Font(size=8, bold=True, color=C_MUTED)
        top.fill = _solid(tone[0] if tone else C_CREAM)
        top.alignment = Alignment(indent=1, vertical="bottom", wrap_text=True)
        cell = ws.cell(5, i, value)
        if i > 7 and value != "n/a":
            cell.number_format = "0.00%"
        cell.font = Font(size=16 if i < 8 else 14, bold=True,
                        color=tone[1] if tone else C_TEXT)
        cell.fill = _solid(tone[0] if tone else C_CREAM)
        cell.alignment = Alignment(indent=1, horizontal="left", vertical="center")
    ws.row_dimensions[4].height = 24
    ws.row_dimensions[5].height = 30
    note = ws.cell(6, 1, accuracy_note())
    note.font = Font(size=9, italic=True, color=C_MUTED)
    note.alignment = Alignment(indent=1, vertical="center")
    ws.row_dimensions[6].height = 20

    _header(ws, 7, [
        "File name", "Sheet", "Permit", "Field Geologist", "Date", "Rows",
        "Rows with errors", "Errors", "Warnings",
        "File setup", "Data", "Accuracy", "Validations",
    ])
    for n, r in enumerate(results):
        row = 8 + n
        values = [
            r["file"], r["sheet"], r["permit"], r["geologist"], r["date"],
            r["row_count"], r["rows_with_errors"], r["errors"], r["warnings"],
        ]
        for c, value in enumerate(values, start=1):
            ws.cell(row, c, value)
        ws.cell(row, 13).value = _checks_cell(r["checks"])
        ws.cell(row, 1).font = Font(bold=True, color=C_TEXT)
        if r["errors"] > 0:
            ws.cell(row, 8).font = Font(bold=True, color=TONES["error"][1])
        if r["warnings"] > 0:
            ws.cell(row, 9).font = Font(bold=True, color=TONES["warning"][1])
        _body(ws, row, 13, 13, False)
        _score(ws, row, 10, r["setup_score"])
        _score(ws, row, 11, r["data_score"])
        _score(ws, row, 12, r["accuracy"], bold=True)
        ws.cell(row, 1).alignment = Alignment(vertical="top", wrap_text=True, indent=1)
        ws.row_dimensions[row].height = max(
            34, 15 * _line_count("\n".join(t for _, t in r["checks"]), 125) + 6
        )
    ws.freeze_panes = "A8"

    # ---- By geologist ----
    geo_sheet = wb.create_sheet("By geologist")
    geo_sheet.sheet_properties.tabColor = TONES["ok"][1]
    g_widths = [26, 10, 10, 10, 16, 10, 12, 13, 13, 13]
    for i, width in enumerate(g_widths, start=1):
        geo_sheet.column_dimensions[get_column_letter(i)].width = width
    geologists = by_geologist(results)
    _banner(
        geo_sheet, "By Field Geologist",
        f"{len(geologists)} geologist(s)  ·  scores pooled over all their sheets",
        len(g_widths),
    )
    geo_note = geo_sheet.cell(5 + len(geologists), 1, accuracy_note())
    geo_note.font = Font(size=9, italic=True, color=C_MUTED)
    _header(geo_sheet, 3, [
        "Field Geologist", "Files", "Sheets", "Rows", "Rows with errors",
        "Errors", "Warnings", "File setup", "Data", "Accuracy",
    ])
    for n, g in enumerate(geologists):
        row = 4 + n
        values = [
            g["geologist"], g["files"], g["sheets"], g["rows"],
            g["rows_with_errors"], g["errors"], g["warnings"],
        ]
        for c, value in enumerate(values, start=1):
            geo_sheet.cell(row, c, value)
        geo_sheet.cell(row, 1).font = Font(bold=True, color=C_TEXT)
        _body(geo_sheet, row, len(g_widths), 0, n % 2 == 1)
        _score(geo_sheet, row, 8, g["setup_score"])
        _score(geo_sheet, row, 9, g["data_score"])
        _score(geo_sheet, row, 10, g["accuracy"], bold=True)
        geo_sheet.row_dimensions[row].height = 20
    geo_sheet.freeze_panes = "A4"

    # ---- Row by row ----
    row_sheet = wb.create_sheet("Row by row")
    row_sheet.sheet_properties.tabColor = "B8860B"
    r_widths = [48, 14, 10, 6, 12, 16, 12, 8, 8, 120]
    for i, width in enumerate(r_widths, start=1):
        row_sheet.column_dimensions[get_column_letter(i)].width = width
    _banner(row_sheet, "Row by row",
            f"{rows_total} data row(s)  ·  {rows_bad} with errors", len(r_widths))
    _header(row_sheet, 3, [
        "File name", "Sheet", "Excel row", "Num", "SampleID", "Sample Type",
        "Status", "Errors", "Warnings", "Issues",
    ])
    issue_sheet = wb.create_sheet("Issues")
    issue_sheet.sheet_properties.tabColor = TONES["error"][1]
    i_widths = [48, 14, 10, 18, 11, 30, 90, 24]
    for i, width in enumerate(i_widths, start=1):
        issue_sheet.column_dimensions[get_column_letter(i)].width = width
    _banner(issue_sheet, "Issues",
            f"{errors} error(s)  ·  {warnings} warning(s)", len(i_widths))
    _header(issue_sheet, 3, [
        "File name", "Sheet", "Excel row", "Column", "Severity", "Check", "Message", "Value",
    ])

    rr = ir = 4

    def add_issue(r, excel_row, i):
        nonlocal ir
        values = [
            r["file"], r["sheet"], excel_row, i["column"] or "",
            "Error" if i["severity"] == "error" else "Warning",
            i["rule"], i["message"], i["value"],
        ]
        for c, value in enumerate(values, start=1):
            issue_sheet.cell(ir, c, value)
        _pill(issue_sheet.cell(ir, 5), TONES[i["severity"]])
        _body(issue_sheet, ir, len(i_widths), 7, ir % 2 == 1)
        issue_sheet.row_dimensions[ir].height = max(
            18, 15 * _line_count(str(i["message"]), 90) + 4
        )
        ir += 1

    for r in results:
        for issue in r["file_issues"]:
            add_issue(r, "", issue)
        for row in r["rows"]:
            status = "OK"
            if row["errors"] > 0:
                status = "Error"
            elif row["warnings"] > 0:
                status = "Warning"
            issues_text = "\n".join(
                f"[{i['severity']}] {i['column'] or '—'}: {i['message']}"
                for i in row["issues"]
            )
            values = [
                r["file"], r["sheet"], row["row"], "",
                row["sample"], row["type"], status,
                row["errors"], row["warnings"], issues_text,
            ]
            for c, value in enumerate(values, start=1):
                row_sheet.cell(rr, c, value)
            tone = (TONES["error"] if row["errors"] > 0
                    else TONES["warning"] if row["warnings"] > 0
                    else TONES["ok"])
            _pill(row_sheet.cell(rr, 7), tone)
            _body(row_sheet, rr, len(r_widths), 10, rr % 2 == 1)
            row_sheet.row_dimensions[rr].height = max(
                20, 15 * _line_count(issues_text, 110) + 4
            )
            rr += 1
            for issue in row["issues"]:
                add_issue(r, row["row"], issue)

    if ir == 4:
        issue_sheet.cell(4, 1, "No issues found.")
    if rr == 4:
        row_sheet.cell(4, 1, "No data rows found.")

    write_duplicates_sheet(wb, results)          # <-- add this line

    for sheet in (ws, geo_sheet, row_sheet, issue_sheet):
        sheet.sheet_view.zoomScale = 90

    wb.save(report_file)


# =====================================================
# COMBINED OUTPUT
# =====================================================

def write_combined(results, combined_file):
    """Write all data rows (with every original column) to one sheet."""
    frames = []
    for r in results:
        for row in r["rows"]:
            rec = {
                "SOURCE_FILE": r["file"],
                "SHEET": r["sheet"],
                "EXCEL_ROW": row["row"],
            }
            rec.update(row.get("values", {}))
            rec["Errors"] = row["errors"]
            rec["Warnings"] = row["warnings"]
            frames.append(rec)
    if not frames:
        print("No rows to combine.")
        return
    df = pd.DataFrame(frames)
    with pd.ExcelWriter(combined_file, engine="openpyxl") as writer:
        df.to_excel(writer, index=False, sheet_name="Combined_Data")
    print(f"Combined {len(df)} rows -> {combined_file}")


# =====================================================
# MAIN
# =====================================================

def discover_sieving_files(folder):
    files = []
    for f in Path(folder).rglob("*.xlsx"):
        if f.name in EXCLUDE_FILES:
            continue
        n = f.name.lower()
        if ("seiv" in n or "siev" in n) and "tracking" in n:
            files.append(f)
    return sorted(files)


def main():
    global S
    folder = sys.argv[1] if len(sys.argv) > 1 else ROOT_FOLDER
    S = find_settings(folder)
    print(f"Scanning: {folder}")
    files = discover_sieving_files(folder)
    print(f"Found {len(files)} sieving tracking sheet file(s).\n")

    workbooks = []
    for i, f in enumerate(files, start=1):
        print(f"[{i}/{len(files)}] {f}")
        try:
            sheets = read_workbook_cells(f)
            workbooks.append((f.name, sheets))
        except Exception as e:
            print(f"    Error opening: {e}")

    if not workbooks:
        print("No workbooks to validate.")
        return

    print("\nValidating...")
    results = validate_workbooks(workbooks)

    print(f"\nWriting report -> {OUTPUT_REPORT}")
    write_validation_report(results, OUTPUT_REPORT)

    print(f"Writing combined -> {COMBINED_OUTPUT}")
    write_combined(results, COMBINED_OUTPUT)

    t = totals(results)
    print("\n" + "=" * 60)
    print("VALIDATION COMPLETE")
    print("=" * 60)
    print(f"Files        : {t['files']}")
    print(f"Sheets       : {t['sheets']}")
    print(f"Rows         : {t['rows']}")
    print(f"Rows w/ error: {t['rows_with_errors']}")
    print(f"Errors       : {t['errors']}")
    print(f"Warnings     : {t['warnings']}")
    if t["accuracy"] is not None:
        print(f"Accuracy     : {t['accuracy']:.2f}%")
    print(f"Report       : {OUTPUT_REPORT}")


if __name__ == "__main__":
    main()