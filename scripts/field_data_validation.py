"""
Daily Field Data Capture sheets: combine + validate.

What it does
1. Combines every daily "Field Data Capture Sheet" workbook found under ROOT_FOLDER
   into Combined_Daily_Field_Data.xlsx (unchanged behaviour).
2. Validates every one of those workbooks and writes Field_Data_Validation_Report.xlsx with
   - "Summary"    : one row per sheet (file name, permit, geologist, date, line, file setup, data and
                    accuracy scores and a bullet-point overview of the checks) plus the totals,
   - "By geologist": the same scores pooled per geologist, for comparing performance,
   - "Row by row" : every data row with its status and the issues found,
   - "Issues"     : one line per issue (file, sheet, Excel row, column, check, message, value).

Every rule, limit, column name and dropdown list is a setting. Edit them in the web app
(Settings), download validation_settings.json and put it in the folder with the daily files
(or next to this script). Without that file the built-in defaults below are used.

Usage:  python field_data_validation.py [folder] [settings file]
Needs:  pip install pandas openpyxl pyarrow

The same rules run in the web app (src/lib/validation/engine.ts). Change both together.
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

ROOT_FOLDER = r"C:\Users\Helal-Store\Downloads\Downloads"
OUTPUT_FILE_NAME = "Combined_Daily_Field_Data.xlsx"
VALIDATION_REPORT_NAME = "Field_Data_Validation_Report.xlsx"
SETTINGS_FILE_NAME = "validation_settings.json"

# Optional incremental cache (speeds up repeated daily runs by skipping unchanged files)
USE_INCREMENTAL_CACHE = True
CACHE_DATA_NAME = ".daily_field_cache.parquet"
CACHE_META_NAME = ".daily_field_cache_meta.json"

# Optional filters (leave empty list [] to include all matching daily files)
# Example: TARGET_DATES = ["16122026"] or PROJECT_CODES = ["PR3796"]
TARGET_DATES = []
PROJECT_CODES = []

# Max rows to scan when searching for NUM and PROGRAMME headers
MAX_HEADER_SCAN_ROWS = 20

# Matches e.g.: 16122026_Field_Data_Capture_Sheet_PR3796_DE.xlsx
DAILY_FILE_PATTERN = re.compile(
    r"^(?P<date>\d{8})[_\s-]+FIELD[_\s]+DATA[_\s]+CAPTURE[_\s]+SHEET(?:[_\s-]+(?P<rest>.+?))?\.xlsx$",
    re.IGNORECASE,
)

# =====================================================
# VALIDATION SETTINGS
# =====================================================

# Built-in defaults. A validation_settings.json exported from the web app overrides them.
DEFAULT_SETTINGS = json.loads(r"""
{
 "version": 1,
 "fileName": {
  "title": "Field_Data_Capture_Sheet",
  "permitPrefix": "PR"
 },
 "sheetName": "Field",
 "headerRow": 6,
 "columns": [
  {
   "key": "Num",
   "label": "Num"
  },
  {
   "key": "Programme",
   "label": "Programme"
  },
  {
   "key": "Campaign",
   "label": "Campaign"
  },
  {
   "key": "Priority",
   "label": "Priority"
  },
  {
   "key": "Target",
   "label": "Target"
  },
  {
   "key": "GPS_Point",
   "label": "GPS_Point"
  },
  {
   "key": "Permit Num",
   "label": "Permit Num"
  },
  {
   "key": "Traverse_Num",
   "label": "Traverse_Num"
  },
  {
   "key": "Field Sequence",
   "label": "Field Sequence"
  },
  {
   "key": "Point",
   "label": "Point"
  },
  {
   "key": "SiteID",
   "label": "SiteID"
  },
  {
   "key": "SampleID",
   "label": "SampleID"
  },
  {
   "key": "SampleType",
   "label": "SampleType"
  },
  {
   "key": "SampleDate",
   "label": "SampleDate"
  },
  {
   "key": "SampleDepth_cm",
   "label": "SampleDepth_cm"
  },
  {
   "key": "SampleWeight_kg",
   "label": "SampleWeight_kg"
  },
  {
   "key": "PL-X_mE",
   "label": "PL-X_mE"
  },
  {
   "key": "PL-Y_mN",
   "label": "PL-Y_mN"
  },
  {
   "key": "X_mE",
   "label": "X_mE"
  },
  {
   "key": "Y_mN",
   "label": "Y_mN"
  },
  {
   "key": "Z_m",
   "label": "Z_m"
  },
  {
   "key": "Datum_Zone",
   "label": "Datum_Zone"
  },
  {
   "key": "Geologist",
   "label": "Geologist"
  },
  {
   "key": "Lithology",
   "label": "Lithology"
  },
  {
   "key": "Alteration",
   "label": "Alteration"
  },
  {
   "key": "Rego-Regime",
   "label": "Rego-Regime"
  },
  {
   "key": "Rego-Type",
   "label": "Rego-Type"
  },
  {
   "key": "RegoThick_cm",
   "label": "RegoThick_cm"
  },
  {
   "key": "SoilColour",
   "label": "SoilColour"
  },
  {
   "key": "SoilType",
   "label": "SoilType"
  },
  {
   "key": "Landform",
   "label": "Landform"
  },
  {
   "key": "SlopeSteep",
   "label": "SlopeSteep"
  },
  {
   "key": "SiteDescription",
   "label": "SiteDescription"
  }
 ],
 "limits": {
  "maxDistance": 60,
  "warnDistance": 25,
  "depthMin": 10,
  "depthMax": 60,
  "weightMin": 8,
  "weightMax": 18,
  "thickMin": 5,
  "thickMax": 200,
  "thickStep": 5,
  "fdupWeightTolerancePct": 20,
  "sampleIdDigits": 7,
  "eastingDigits": 6,
  "northingDigits": 7,
  "spacingTolerance": 5,
  "zMin": 0,
  "zMax": 3000
 },
 "accuracy": {
  "setupWeightPct": 20,
  "warningWeightPct": 25,
  "goodFrom": 95,
  "fairFrom": 85
 },
 "qaqc": {
  "cycle": 100,
  "blankPositions": [
   1
  ],
  "stdPositions": [
   35,
   85
  ],
  "fdupEvery": 40
 },
 "lists": {
  "Programme": [
   "Soil Sampling"
  ],
  "Campaign": [],
  "Priority": [],
  "Target": [],
  "Permit Num": [
   "3419",
   "3446",
   "3531",
   "3555",
   "3557",
   "3661",
   "3794",
   "3795",
   "3796",
   "3797",
   "3798",
   "3829",
   "3833",
   "3835",
   "3836"
  ],
  "Datum_Zone": [
   "29N"
  ],
  "Geologist": [
   "MK",
   "MB",
   "MW",
   "ID",
   "AB",
   "MV",
   "DE",
   "AD",
   "AS",
   "IM",
   "NC",
   "JN"
  ],
  "Lithology": [
   "REG",
   "XC",
   "FAI",
   "APL",
   "FSP",
   "FPG",
   "GRA",
   "GRD",
   "GMO",
   "PGM",
   "FQP",
   "ASY",
   "GTO",
   "DIO",
   "MDL",
   "HBP",
   "IFP",
   "MGB",
   "MAF",
   "MBF",
   "IAN",
   "MBB",
   "MBS",
   "MBP",
   "FDA",
   "MTU",
   "FRA",
   "IAB",
   "FVL",
   "IVL",
   "VOC",
   "VOB",
   "VCC",
   "VST",
   "VSH",
   "VSL",
   "SCT",
   "SCC",
   "SDO",
   "SD",
   "SMD",
   "SQZ",
   "SST",
   "SSH",
   "SSL",
   "MAM",
   "SHF",
   "MGN",
   "MSH",
   "MAR",
   "SHP",
   "PHY",
   "UPX",
   "MSC",
   "BRE",
   "VQZ",
   "CONT",
   "NORE"
  ],
  "Alteration": [
   "AB",
   "BT",
   "CH",
   "CY",
   "EP",
   "FU",
   "HE",
   "KO",
   "LM",
   "MV",
   "SE",
   "SI",
   "TA",
   "GR"
  ],
  "Rego-Regime": [
   "F",
   "R",
   "E",
   "D",
   "X"
  ],
  "Rego-Type": [
   "DCAM",
   "DFER",
   "DMOT",
   "TSIL",
   "TALL",
   "TCLY",
   "TCOL",
   "TLAT",
   "TMLT",
   "TNLT",
   "TPLT",
   "MLAT",
   "TSND",
   "TSOL",
   "NSOL",
   "NSOT",
   "NSOR",
   "XLSP",
   "XUSP",
   "ROCK"
  ],
  "SoilColour": [
   "BG",
   "BK",
   "BRN",
   "BU",
   "CRM",
   "GR",
   "GRY",
   "KH",
   "LM",
   "MV",
   "OL",
   "ORG",
   "PK",
   "PU",
   "BFF",
   "RED",
   "TN",
   "WH",
   "YLW"
  ],
  "SoilType": [
   "C",
   "S",
   "CS",
   "SC",
   "AB"
  ],
  "Landform": [
   "HT",
   "SS",
   "GS",
   "AP",
   "VF",
   "FT",
   "SW"
  ],
  "SlopeSteep": [
   "FLT",
   "MOD",
   "STP"
  ]
 },
 "requirements": {
  "Num": "RCOORR",
  "Programme": "RRRRRR",
  "Campaign": "RRRRRR",
  "Priority": "RRRRRR",
  "Permit Num": "RRRRRR",
  "Target": "RRRRRR",
  "Traverse_Num": "RCRRRR",
  "Field Sequence": "RCBBRR",
  "Point": "RCBBRR",
  "SiteID": "RCBBRR",
  "GPS_Point": "RCBBBO",
  "SampleID": "RRRRBB",
  "SampleDate": "RCRRRR",
  "Geologist": "RCRROR",
  "SampleDepth_cm": "RRBBBB",
  "SampleWeight_kg": "RRBBBB",
  "PL-X_mE": "RCBBRR",
  "PL-Y_mN": "RCBBRR",
  "X_mE": "RCBBBO",
  "Y_mN": "RCBBBO",
  "Z_m": "OCBBBO",
  "Datum_Zone": "RCOOOO",
  "Lithology": "RCBBBB",
  "Alteration": "RCBBBB",
  "Rego-Regime": "RCBBBB",
  "Rego-Type": "RCBBBB",
  "RegoThick_cm": "RCBBBB",
  "SoilColour": "RCBBBB",
  "SoilType": "RCBBBB",
  "Landform": "RCBBBB",
  "SlopeSteep": "RCBBBB"
 },
 "permitBorders": {
 "datumZone": "29N",
 "toleranceMeters": 0,
 "polygons": {
  "3794": [
   [
    247999.997,
    2675000.005
   ],
   [
    277999.998,
    2675000.003
   ],
   [
    277999.998,
    2660000.003
   ],
   [
    250000.0,
    2660000.0
   ],
   [
    249999.998,
    2657000.003
   ],
   [
    254999.998,
    2657000.003
   ],
   [
    254999.998,
    2652000.003
   ],
   [
    247999.997,
    2652000.005
   ]
  ],
  "3795": [
   [
    276999.998,
    2635000.003
   ],
   [
    293999.998,
    2635000.003
   ],
   [
    293999.998,
    2633000.003
   ],
   [
    306999.998,
    2633000.003
   ],
   [
    306999.998,
    2621000.003
   ],
   [
    276999.998,
    2621000.003
   ]
  ],
  "3796": [
   [
    207999.998,
    2658000.003
   ],
   [
    241999.997,
    2658000.005
   ],
   [
    241999.998,
    2675000.003
   ],
   [
    247999.998,
    2675000.003
   ],
   [
    247999.998,
    2652000.003
   ],
   [
    207999.997,
    2652000.005
   ]
  ],
  "3797": [
   [
    195999.998,
    2697000.003
   ],
   [
    233999.998,
    2697000.003
   ],
   [
    233999.998,
    2685000.003
   ],
   [
    223999.998,
    2685000.003
   ],
   [
    223999.998,
    2687000.003
   ],
   [
    195999.998,
    2687000.003
   ]
  ],
  "3798": [
   [
    399999.998,
    2526000.003
   ],
   [
    410999.998,
    2526000.003
   ],
   [
    410999.998,
    2527000.003
   ],
   [
    413999.998,
    2527000.003
   ],
   [
    413999.998,
    2530000.003
   ],
   [
    414999.998,
    2530000.003
   ],
   [
    414999.998,
    2553000.003
   ],
   [
    422999.998,
    2553000.003
   ],
   [
    422999.998,
    2515000.003
   ],
   [
    399999.998,
    2515000.003
   ]
  ],
  "3835": [
   [
    198000.0,
    2712000.0
   ],
   [
    211000.0,
    2712000.0
   ],
   [
    211000.0,
    2697000.0
   ],
   [
    198000.0,
    2697000.0
   ]
  ],
  "3836": [
   [
    198000.0,
    2742000.0
   ],
   [
    213000.0,
    2742000.0
   ],
   [
    213000.0,
    2738000.0
   ],
   [
    215000.0,
    2738000.0
   ],
   [
    215000.0,
    2736000.0
   ],
   [
    216000.0,
    2736000.0
   ],
   [
    216000.0,
    2733000.0
   ],
   [
    218000.0,
    2733000.0
   ],
   [
    218000.0,
    2730000.0
   ],
   [
    198000.0,
    2730000.0
   ]
  ],
  "3833": [
   [
    198000.0,
    2757000.0
   ],
   [
    210000.001,
    2757000.004
   ],
   [
    210000.0,
    2752000.0
   ],
   [
    211000.0,
    2752000.0
   ],
   [
    211000.0,
    2748000.0
   ],
   [
    212000.0,
    2748000.0
   ],
   [
    212000.0,
    2742000.0
   ],
   [
    198000.0,
    2742000.0
   ]
  ],
  "3446": [
   [
    197000.0,
    2786000.0
   ],
   [
    200999.995,
    2786000.003
   ],
   [
    201000.0,
    2781999.995
   ],
   [
    203999.996,
    2781999.999
   ],
   [
    203999.997,
    2770000.0
   ],
   [
    210000.002,
    2770000.004
   ],
   [
    210000.001,
    2757000.004
   ],
   [
    196853.036,
    2756957.413
   ]
  ],
  "3419": [
   [
    364999.994,
    2548000.008
   ],
   [
    386000.003,
    2547999.999
   ],
   [
    386000.004,
    2526000.002
   ],
   [
    370999.996,
    2526000.002
   ],
   [
    371000.001,
    2526999.997
   ],
   [
    369000.0,
    2526999.999
   ],
   [
    368999.998,
    2526000.004
   ],
   [
    364999.994,
    2526000.008
   ]
  ],
  "3555": [
   [
    319999.998,
    2680000.003
   ],
   [
    320000.003,
    2699999.998
   ],
   [
    316999.995,
    2700000.002
   ],
   [
    317000.002,
    2706000.002
   ],
   [
    314999.999,
    2705999.999
   ],
   [
    315000.003,
    2711000.002
   ],
   [
    313999.998,
    2711000.004
   ],
   [
    313999.997,
    2711999.997
   ],
   [
    312000.0,
    2711999.997
   ],
   [
    312000.001,
    2713000.001
   ],
   [
    310999.999,
    2713000.0
   ],
   [
    311000.005,
    2714000.0
   ],
   [
    309999.997,
    2714000.002
   ],
   [
    309999.998,
    2719999.997
   ],
   [
    319000.002,
    2720000.004
   ],
   [
    319000.0,
    2714000.001
   ],
   [
    321000.002,
    2714000.004
   ],
   [
    320999.995,
    2710000.001
   ],
   [
    323999.996,
    2710000.004
   ],
   [
    323999.996,
    2705999.998
   ],
   [
    326999.999,
    2706000.001
   ],
   [
    327000.005,
    2700000.002
   ],
   [
    332000.001,
    2699999.995
   ],
   [
    332012.442,
    2679995.394
   ]
  ],
  "3557": [
   [
    373999.996,
    2722000.001
   ],
   [
    380000.001,
    2721999.999
   ],
   [
    379999.996,
    2720000.003
   ],
   [
    385999.995,
    2719999.998
   ],
   [
    386000.002,
    2710000.002
   ],
   [
    390000.0,
    2709999.996
   ],
   [
    390000.002,
    2708000.0
   ],
   [
    397999.997,
    2708000.001
   ],
   [
    397999.999,
    2697000.0
   ],
   [
    401000.002,
    2697000.0
   ],
   [
    400999.996,
    2683000.003
   ],
   [
    393000.0,
    2683000.0
   ],
   [
    393000.0,
    2690000.0
   ],
   [
    389000.0,
    2690000.0
   ],
   [
    389000.0,
    2697000.0
   ],
   [
    379999.999,
    2696999.999
   ],
   [
    380000.0,
    2708999.997
   ],
   [
    375999.995,
    2708999.996
   ],
   [
    375999.995,
    2710000.005
   ],
   [
    373999.995,
    2709999.997
   ]
  ],
  "3531": [
   [
    422999.996,
    2640000.001
   ],
   [
    439999.996,
    2639999.999
   ],
   [
    439999.998,
    2620000.0
   ],
   [
    449999.997,
    2619999.999
   ],
   [
    449999.996,
    2615000.004
   ],
   [
    422999.995,
    2615000.004
   ]
  ],
  "3502": [
   [
    509999.999,
    2676000.0
   ],
   [
    525000.001,
    2676000.0
   ],
   [
    525000.002,
    2689000.004
   ],
   [
    527999.999,
    2689000.0
   ],
   [
    527999.997,
    2685999.998
   ],
   [
    543000.0,
    2685999.999
   ],
   [
    543000.005,
    2667000.004
   ],
   [
    509999.997,
    2666999.995
   ]
  ]
 }
},
 "rules": {
  "fileName": "default",
  "sheetName": "default",
  "fileVsData": "default",
  "headers": "default",
  "distance": "default",
  "permitBorders": "default",
  "required": "default",
  "mustBeBlank": "default",
  "format": "default",
  "codeList": "default",
  "consistency": "default",
  "duplicates": "default",
  "order": "default",
  "fdup": "default",
  "qaqc": "default",
  "range": "default",
  "gaps": "default",
  "spaces": "default",
  "spacing": "default"
 }
}

""")
S = DEFAULT_SETTINGS  # the settings in use; set by validate_workbooks()

R_FILE_NAME = "File name standard"
R_SHEET_NAME = "Sheet name"
R_FILE_VS_DATA = "File name vs data inside"
R_HEADERS = "Column headers"
R_DISTANCE = "Planned vs actual distance"
R_PERMIT_BORDERS = "Permit borders"
R_REQUIRED = "Required fields"
R_MUST_BE_BLANK = "Fields that must be blank"
R_FORMAT = "Format / data type"
R_CODE_LIST = "Code lists"
R_CONSISTENCY = "Consistency"
R_DUPLICATES = "Duplicates"
R_ORDER = "Sequence order"
R_FDUP = "Field duplicate vs parent"
R_QAQC = "QAQC insertion positions"
R_RANGE = "Range check"
R_GAPS = "SampleID gaps"
R_SPACES = "Spaces / typing"
R_SPACING = "Planned point spacing"
HEADLINE_RULES = [R_FILE_NAME, R_SHEET_NAME, R_FILE_VS_DATA, R_HEADERS, R_DISTANCE]
# the checks on the file itself; they make the "file setup" part of the accuracy
SETUP_RULES = [R_FILE_NAME, R_SHEET_NAME, R_HEADERS, R_FILE_VS_DATA]
ALL_RULES = HEADLINE_RULES + [
    R_REQUIRED, R_MUST_BE_BLANK, R_FORMAT, R_CODE_LIST, R_CONSISTENCY, R_DUPLICATES, R_ORDER,
    R_FDUP, R_QAQC, R_RANGE, R_GAPS, R_SPACES, R_SPACING, R_PERMIT_BORDERS,
]

RULE_IDS = {
    R_PERMIT_BORDERS: "permitBorders",
    R_FILE_NAME: "fileName", R_SHEET_NAME: "sheetName", R_FILE_VS_DATA: "fileVsData", R_HEADERS: "headers",
    R_DISTANCE: "distance", R_REQUIRED: "required", R_MUST_BE_BLANK: "mustBeBlank", R_FORMAT: "format",
    R_CODE_LIST: "codeList", R_CONSISTENCY: "consistency", R_DUPLICATES: "duplicates", R_ORDER: "order",
    R_FDUP: "fdup", R_QAQC: "qaqc", R_RANGE: "range", R_GAPS: "gaps", R_SPACES: "spaces", R_SPACING: "spacing",
}

# Requirement letters, per sample type in this order:
# R = required, B = must be blank, O = optional, C = copy of parent (field duplicate)
TYPES = ["SOF", "Fdup", "STD", "Blank", "Cancelled", "ABD"]
FDUP_SKIP = {"SampleID", "SampleType", "SampleWeight_kg", "SiteDescription"}
ALIASES = {"Campaign": ["CAMPAIN"], "PL-X_mE": ["PLANNEDXME"], "PL-Y_mN": ["PLANNEDYMN"]}

EXCEL_EPOCH = date(1899, 12, 30)


# =====================================================
# HELPERS (combine)
# =====================================================

def normalize(text):
    """
    Ignore:
    - Case
    - Spaces
    - Underscores
    - Hyphens
    - Special characters
    """
    return re.sub(r"[^A-Z0-9]", "", str(text).upper().strip())


def parse_daily_filename(filename):
    """
    Extract date, project code, and suffix from filenames like:
    16122026_Field_Data_Capture_Sheet_PR3796_DE.xlsx
    Returns a dict if matched, otherwise None.
    """
    match = DAILY_FILE_PATTERN.match(filename)
    if not match:
        return None

    raw_date = match.group("date")
    try:
        parsed_date = datetime.strptime(raw_date, "%d%m%Y").date()
    except ValueError:
        return None

    rest = (match.group("rest") or "").strip("_- ")
    parts = [p for p in re.split(r"[_\s-]+", rest) if p]

    project_code = None
    suffix = None

    if parts:
        for idx, part in enumerate(parts):
            if re.match(r"^PR\d+$", part, re.IGNORECASE):
                project_code = part.upper()
                remaining = parts[:idx] + parts[idx + 1 :]
                suffix = "_".join(remaining).upper() if remaining else None
                break

        if project_code is None:
            project_code = parts[0].upper()
            suffix = "_".join(parts[1:]).upper() if len(parts) > 1 else None

    return {
        "raw_date": raw_date,
        "file_date": parsed_date.isoformat(),
        "project_code": project_code,
        "file_suffix": suffix,
    }


def detect_sheets_and_headers(file_path, max_rows=20):
    """
    Open workbook once in read-only mode and return a dict mapping
    sheet_name -> header_row_index for sheets containing NUM and PROGRAMME.
    """
    matching_sheets = {}
    wb = load_workbook(file_path, read_only=True, data_only=True)
    try:
        for sheet_name in wb.sheetnames:
            ws = wb[sheet_name]
            for row_idx, row in enumerate(ws.iter_rows(max_row=max_rows, values_only=True)):
                normalized_vals = {normalize(v) for v in row if v is not None}
                if "NUM" in normalized_vals and "PROGRAMME" in normalized_vals:
                    matching_sheets[sheet_name] = row_idx
                    break
    finally:
        wb.close()

    return matching_sheets


def load_cache(cache_meta_file, cache_data_file):
    """Load previously processed file metadata and DataFrame if available."""
    if not USE_INCREMENTAL_CACHE:
        return {}, None

    if cache_meta_file.exists() and cache_data_file.exists():
        try:
            with open(cache_meta_file, "r", encoding="utf-8") as f:
                meta_map = json.load(f)
            cached_df = pd.read_parquet(cache_data_file)
            return meta_map, cached_df
        except Exception as e:
            print(f"Warning: Could not load cache ({e}). Reprocessing all files.")

    return {}, None


def save_cache(meta_map, combined_df, cache_meta_file, cache_data_file):
    """Persist processed file signatures and combined DataFrame for fast reruns."""
    if not USE_INCREMENTAL_CACHE or combined_df is None or combined_df.empty:
        return

    try:
        # Ensure object/mixed columns serialize cleanly to Parquet
        safe_df = combined_df.copy()
        for col in safe_df.columns:
            if safe_df[col].dtype == "object":
                safe_df[col] = safe_df[col].astype(str).replace({"None": None, "nan": None})
        safe_df.to_parquet(cache_data_file, index=False)

        with open(cache_meta_file, "w", encoding="utf-8") as f:
            json.dump(meta_map, f, indent=2)
    except Exception as e:
        print(f"Warning: Could not save cache ({e}).")


# =====================================================
# VALIDATION ENGINE
# =====================================================
# A cell is a tuple (value, is_date). For a real Excel date, value is the Excel serial number.

EMPTY = (None, False)


def load_settings(path):
    """Read a settings file exported from the web app; anything missing keeps its default."""
    with open(path, "r", encoding="utf-8") as f:
        raw = json.load(f)
    d = DEFAULT_SETTINGS
    if not isinstance(raw, dict):
        return d
    s = json.loads(json.dumps(d))
    s["permitBorders"] = normalize_permit_borders(raw.get("permitBorders"), d["permitBorders"])
    for section in ("fileName", "limits", "qaqc", "lists", "requirements", "rules"):
        if isinstance(raw.get(section), dict):
            s[section].update(raw[section])
    if isinstance(raw.get("accuracy"), dict):
        for key in s["accuracy"]:
            v = raw["accuracy"].get(key)
            if isinstance(v, (int, float)) and not isinstance(v, bool):
                s["accuracy"][key] = min(100, max(0, v))
    if isinstance(raw.get("sheetName"), str) and raw["sheetName"].strip():
        s["sheetName"] = raw["sheetName"]
    if isinstance(raw.get("headerRow"), (int, float)):
        s["headerRow"] = max(1, int(round(raw["headerRow"])))
    if isinstance(raw.get("columns"), list):
        cols = [c for c in raw["columns"] if isinstance(c, dict) and "key" in c and "label" in c]
        known = {c["key"] for c in cols}
        s["columns"] = cols + [c for c in d["columns"] if c["key"] not in known]
    s["lists"] = {k: [str(x) for x in v] for k, v in s["lists"].items() if isinstance(v, list)}
    return s


def apply_mode(rule, severity):
    mode = S["rules"].get(RULE_IDS.get(rule, ""), "default")
    if mode == "off":
        return None
    return severity if mode == "default" else mode


def squeeze(v):
    return re.sub(r"\s+", "", v.upper())


def file_name_example():
    return f"16122026_{S['fileName']['title']}_{S['fileName']['permitPrefix']}3796_DE.xlsx"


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
        return EMPTY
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


def parse_file_name(file_name):
    words = [re.escape(w) for w in S["fileName"]["title"].split()]
    prefix = re.escape(S["fileName"]["permitPrefix"])
    strict = re.fullmatch(
        r"(\d{2})(\d{2})(\d{4})_" + " ".join(words) + "_" + prefix + r"(\d+)_([A-Z]{2,4})\.xlsx", file_name)
    m = strict or re.fullmatch(
        r"(\d{2})(\d{2})(\d{4})[_\s-]+" + r"[_\s]+".join(words) + r"[_\s-]+(?:" + prefix + r")?(\d+)[_\s-]+([A-Za-z]+)\.xlsx?",
        file_name, re.IGNORECASE)
    pattern = f"DDMMYYYY_{S['fileName']['title']}_{S['fileName']['permitPrefix']}<permit>_<geologist>.xlsx"
    example = file_name_example()
    if not m:
        return {
            "standard": False,
            "reason": f"“{file_name}” does not follow {pattern} (e.g. {example})",
            "date": None, "permit": "", "geologist": "",
        }
    serial = date_to_serial(int(m.group(3)), int(m.group(2)), int(m.group(1)))
    reason = ""
    if not strict:
        reason = f"“{file_name}” is close but not exact: use {pattern} (e.g. {example})"
    elif serial is None:
        reason = f"“{m.group(1)}{m.group(2)}{m.group(3)}” at the start of the file name is not a valid DDMMYYYY date"
    return {
        "standard": reason == "", "reason": reason, "date": serial,
        "permit": m.group(4), "geologist": m.group(5).upper(),
    }


def find_header_row(rows, max_rows=MAX_HEADER_SCAN_ROWS):
    for i, row in enumerate(rows[:max_rows]):
        vals = {norm(c[0]) for c in row}
        if "NUM" in vals and "PROGRAMME" in vals:
            return i
    return None


def read_meta(rows, header_idx):
    meta = {"permit": "", "geologist": "", "date": None, "line": ""}
    for row in rows[:header_idx]:
        for c, cell in enumerate(row):
            if not isinstance(cell[0], str):
                continue
            m = re.fullmatch(r"\s*([A-Za-z ]+?)\s*:\s*(.*)", cell[0], re.DOTALL)
            if not m:
                continue
            label = norm(m.group(1))
            value = m.group(2).strip()
            nxt = EMPTY
            if value == "":
                nxt = row[c + 1] if c + 1 < len(row) else EMPTY
                if not is_blank(nxt) and ":" not in str(nxt[0]):
                    value = display(nxt).strip()
            if value == "":
                continue
            if label in ("PERMITNUM", "PERMIT"):
                meta["permit"] = re.sub(r"\.0+$", "", value)
            elif label in ("GEO", "GEOLOGIST"):
                meta["geologist"] = value.upper()
            elif label == "LINE":
                meta["line"] = value
            elif label == "DATE":
                if nxt[1] and isinstance(nxt[0], (int, float)):
                    meta["date"] = int(nxt[0] // 1)
                else:
                    d = re.fullmatch(r"(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})", value)
                    if d:
                        meta["date"] = date_to_serial(int(d.group(3)), int(d.group(2)), int(d.group(1)))
    return meta


def normalize_permit_borders(raw, fallback):
    if not isinstance(raw, dict):
        return fallback
    polygons = {}
    value = raw.get("polygons")
    if isinstance(value, dict):
        for permit, points in value.items():
            if (not isinstance(points, list) or len(points) < 3 or
                    not all(isinstance(p, list) and len(p) == 2 and
                            all(isinstance(n, (int, float)) and not isinstance(n, bool) and math.isfinite(n) for n in p)
                            for p in points)):
                raise ValueError(f"Permit {permit} needs at least three valid metre-coordinate corners.")
            key = re.sub(r"^PR", "", permit.strip(), flags=re.IGNORECASE)
            if not re.fullmatch(r"[0-9]+", key) or len({tuple(p) for p in points}) < 3:
                raise ValueError(f"Invalid permit polygon: {permit}.")
            polygons[key] = points
    tolerance = raw.get("toleranceMeters")
    return {
        "datumZone": raw["datumZone"].strip() if isinstance(raw.get("datumZone"), str) else fallback["datumZone"],
        "toleranceMeters": max(0, tolerance) if isinstance(tolerance, (int, float)) and not isinstance(tolerance, bool) and math.isfinite(tolerance) else fallback["toleranceMeters"],
        "polygons": fallback["polygons"] if "polygons" not in raw else polygons,
    }


def inside_permit(x, y, polygon, tolerance):
    inside = False
    for i, a in enumerate(polygon):
        b = polygon[(i + 1) % len(polygon)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        length_squared = dx * dx + dy * dy
        t = 0 if length_squared == 0 else max(0, min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / length_squared))
        if math.hypot(x - a[0] - t * dx, y - a[1] - t * dy) <= tolerance + 1e-7:
            return True
        if (a[1] > y) != (b[1] > y) and x < a[0] + (y - a[1]) * dx / dy:
            inside = not inside
    return inside


def line_contains_traverse(line, traverse):
    """Match explicit traverses or inclusive numeric ranges with the same prefix."""
    if any(part.strip() == traverse for part in re.split(r"[/,;]+", line)):
        return True
    target = re.fullmatch(r"([A-Za-z][A-Za-z0-9_-]*?)(\d+)", traverse)
    if not target:
        return False
    ranges = re.finditer(
        r"(?:^|[\s,;/])([A-Za-z][A-Za-z0-9_-]*?)(\d+)\s*,?\s*(?:to|[-–—])\s*"
        r"([A-Za-z][A-Za-z0-9_-]*?)(\d+)(?=$|[\s,;/])", line, re.IGNORECASE)
    for match in ranges:
        if match[1] != match[3] or target[1] != match[1]:
            continue
        start, end, value = int(match[2]), int(match[4]), int(target[2])
        if min(start, end) <= value <= max(start, end):
            return True
    return False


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


def empty_result(file_name, sheet_name):
    return {
        "file": file_name, "sheet": sheet_name, "permit": "", "geologist": "", "date": "",
        "line": "", "row_count": 0, "rows_with_errors": 0, "errors": 0, "warnings": 0,
        "cells_checked": 0, "cells_with_errors": 0, "cells_with_warnings": 0,
        "setup_checks": 0, "setup_lost": 0, "header_units": 1,
        "setup_score": None, "data_score": None, "accuracy": None,
        "checks": [], "file_issues": [], "rows": [],
    }


def make_issue(excel_row, column, severity, rule, message, value=""):
    return {"row": excel_row, "column": column, "severity": severity, "rule": rule,
            "message": message, "value": value}


class Row:
    def __init__(self, excel_row, raw, col_index):
        self.raw = raw
        self.col_index = col_index
        type_text = self.text("SampleType")
        self.type = next((t for t in TYPES if t.upper() == type_text.upper()), None)
        self.res = {
            "row": excel_row, "num": self.text("Num"), "site": self.text("SiteID"),
            "sample": self.text("SampleID"), "type": type_text,
            "errors": 0, "warnings": 0, "issues": [],
            # header text of the cells that count for the accuracy: filled in, or required for the sample type
            "checked": [c["label"] for c in S["columns"] if self._counts(c["key"])],
        }

    def _counts(self, col):
        if col not in self.col_index:
            return False
        if col == "SampleType" or not is_blank(self.get(col)):
            return True
        rule = S["requirements"].get(col)
        return bool(rule) and self.type is not None and rule[TYPES.index(self.type)] in ("R", "C")

    def get(self, col):
        i = self.col_index.get(col)
        if i is None or i >= len(self.raw):
            return EMPTY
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
        # messages are written with the built-in column name; show the header text the user chose
        if column and label != column:
            message = message.replace(column, label)
        self.res["issues"].append(make_issue(
            self.res["row"], label, severity, rule, message,
            display(self.get(column)) if column else "",
        ))


def label_of(key):
    for c in S["columns"]:
        if c["key"] == key:
            return c["label"]
    return key


def digits(n):
    return len(str(int(abs(n))))


def validate_sheet(file_name, parsed, sheet_name, rows_in, header_idx, today):
    result = empty_result(file_name, sheet_name)
    sample_ids = {}
    columns = S["columns"]
    keys = [c["key"] for c in columns]
    L = S["limits"]

    def file_issue(severity, rule, message, value=""):
        severity = apply_mode(rule, severity)
        if severity is not None:
            result["file_issues"].append(make_issue(None, None, severity, rule, message, value))

    # 1. file name standard, and the name of the sheet that holds the data
    if not parsed["standard"]:
        file_issue("error", R_FILE_NAME, parsed["reason"], file_name)
    if sheet_name != S["sheetName"]:
        file_issue("error", R_SHEET_NAME,
                   f"The sheet holding the data is named “{sheet_name}”; it must be named “{S['sheetName']}”",
                   sheet_name)

    # 3. header row and column names
    if header_idx + 1 != S["headerRow"]:
        file_issue("error", R_HEADERS,
                   f"Column names are in row {header_idx + 1}; they must be in row {S['headerRow']}")
    raw_names = ["" if c[0] is None else str(display(c)) for c in rows_in[header_idx]]
    actual = [v.strip() for v in raw_names]
    while actual and actual[-1] == "":
        actual.pop()

    def matches(col, found):
        return found != "" and (norm(found) == norm(col["label"]) or norm(found) in ALIASES.get(col["key"], []))

    def at(i):
        return actual[i] if i < len(actual) else ""

    positional = 0
    for i, col in enumerate(columns):
        name = col["label"]
        found = at(i)
        if found != name:
            letter = get_column_letter(i + 1)
            file_issue("error", R_HEADERS,
                       f"Column {letter}: “{name}” is missing" if found == ""
                       else f"Column {letter}: found “{found}”, expected “{name}”", found)
        elif raw_names[i] != found:
            file_issue("error", R_HEADERS,
                       f"Column {get_column_letter(i + 1)}: “{name}” has leading or trailing spaces", raw_names[i])
        if matches(col, found):
            positional += 1
    for i in range(len(columns), len(actual)):
        if actual[i] != "":
            file_issue("error", R_HEADERS,
                       f"Column {get_column_letter(i + 1)}: unexpected extra column “{actual[i]}”", actual[i])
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

    # the sheet's own line above the column names: Permit Num, Date, Geo, Line
    meta = read_meta(rows_in, header_idx)
    result["permit"] = meta["permit"]
    result["geologist"] = meta["geologist"]
    result["date"] = "" if meta["date"] is None else format_serial(meta["date"])
    result["line"] = meta["line"]

    # 2. file name vs the data inside
    if parsed["permit"] and meta["permit"] and parsed["permit"] != meta["permit"]:
        file_issue("error", R_FILE_VS_DATA,
                   f"File name says permit {parsed['permit']}, the sheet header says {meta['permit']}", meta["permit"])
    if parsed["geologist"] and meta["geologist"] and parsed["geologist"] != meta["geologist"]:
        file_issue("error", R_FILE_VS_DATA,
                   f"File name says geologist {parsed['geologist']}, the sheet header says {meta['geologist']}",
                   meta["geologist"])
    if parsed["date"] is not None and meta["date"] is not None and parsed["date"] != meta["date"]:
        file_issue("error", R_FILE_VS_DATA,
                   f"File name says {format_serial(parsed['date'])}, the sheet header says {format_serial(meta['date'])}",
                   format_serial(meta["date"]))
    ref_permit = parsed["permit"] or meta["permit"]
    ref_geo = parsed["geologist"] or meta["geologist"]
    ref_date = parsed["date"] if parsed["date"] is not None else meta["date"]
    ref_source = ("file name" if (parsed["permit"] or parsed["geologist"] or parsed["date"] is not None)
                  else "sheet header")

    rows = []
    for r in range(header_idx + 1, len(rows_in)):
        row = Row(r + 1, rows_in[r], col_index)
        if not any(c != "Num" and not is_blank(row.get(c)) for c in keys):
            continue
        rows.append(row)

    by_site = {}
    for row in rows:
        site = row.text("SiteID")
        if row.type != "Fdup" and site != "" and site not in by_site:
            by_site[site] = row

    last_seq, last_date, seen_point, seen_site, seen_sample, gps_site = {}, {}, {}, {}, {}, {}
    last_gps = None
    last_sample_id = None
    last_num = None

    for i, row in enumerate(rows):
        rtype = row.type
        type_text = row.text("SampleType")
        type_idx = TYPES.index(rtype) if rtype else -1
        add = row.add
        excel_row = row.res["row"]

        if "SampleType" in col_index:
            if type_text == "":
                add("SampleType", "error", R_REQUIRED, "SampleType is required")
            elif rtype is None:
                add("SampleType", "error", R_CODE_LIST,
                    f"“{type_text}” is not an allowed SampleType ({', '.join(TYPES)})")
            elif rtype != type_text:
                add("SampleType", "error", R_CODE_LIST, f"“{type_text}” must be written exactly “{rtype}”")

        # required / must be blank, by SampleType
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
                    add(col, "error", R_MUST_BE_BLANK, f"{col} must be blank for {rtype}")

        # spaces
        for col in keys:
            if col == "SiteDescription":
                continue
            v = row.get(col)[0]
            if isinstance(v, str) and v.strip() != "" and v != v.strip():
                add(col, "error", R_SPACES, f"{col} has leading or trailing spaces")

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

        # Num: the running number of the station (a field duplicate repeats its parent's)
        row_num = int_col("Num")
        if row_num is not None and rtype != "Fdup":
            if last_num is not None and row_num == last_num:
                add("Num", "error", R_DUPLICATES, f"Num {row_num} is repeated")
            elif last_num is not None and row_num != last_num + 1:
                add("Num", "warning", R_ORDER, f"Num {row_num} does not follow the previous one ({last_num})")
            last_num = row_num

        traverse = row.text("Traverse_Num")
        campaign = row.text("Campaign")
        gps = int_col("GPS_Point")
        permit = int_col("Permit Num")
        seq = int_col("Field Sequence")
        point = int_col("Point")
        depth = int_col("SampleDepth_cm")
        thick = int_col("RegoThick_cm")
        weight = dec_col("SampleWeight_kg")
        plx = dec_col("PL-X_mE")
        ply = dec_col("PL-Y_mN")
        x = dec_col("X_mE")
        y = dec_col("Y_mN")
        z = dec_col("Z_m")

        if permit is not None and ((plx is not None and ply is not None) or (x is not None and y is not None)):
            border = S["permitBorders"]
            polygon = border["polygons"].get(str(permit))
            if not polygon:
                add("Permit Num", "warning", R_PERMIT_BORDERS,
                    f"No border polygon configured for permit PR{permit}; planned and actual positions were not checked")
            elif not border["datumZone"] or row.text("Datum_Zone") != border["datumZone"]:
                zone = border["datumZone"] or "an unconfirmed datum/zone"
                add("Datum_Zone", "warning", R_PERMIT_BORDERS,
                    f"Permit PR{permit} borders use {zone}; Datum_Zone must match before checking positions")
            else:
                for label, col, px, py in (("Planned", "PL-X_mE", plx, ply), ("Actual", "X_mE", x, y)):
                    if px is not None and py is not None and not inside_permit(px, py, polygon, border["toleranceMeters"]):
                        add(col, "error", R_PERMIT_BORDERS,
                            f"{label} position ({fmt_num(px)}, {fmt_num(py)}) is outside permit PR{permit} border (tolerance {fmt_num(border['toleranceMeters'])} m)")

        priority = row.text("Priority")
        if priority != "" and not S["lists"].get("Priority") and not re.fullmatch(r"Priority ?[0-9]+", priority):
            add("Priority", "error", R_FORMAT, f"“{priority}” is not a valid priority (e.g. Priority 1)")

        if permit is not None:
            if ref_permit and str(permit) != ref_permit:
                add("Permit Num", "error", R_FILE_VS_DATA,
                    f"Permit {permit} differs from the {ref_source} ({ref_permit})")

        if traverse != "":
            m = re.fullmatch(r"([A-Z0-9]+)_T[0-9]{3}", traverse)
            if not m:
                add("Traverse_Num", "error", R_FORMAT,
                    f"“{traverse}” must look like <CAMPAIGN>_T### (e.g. INFL_T011)")
            elif campaign != "" and m.group(1) != campaign:
                add("Campaign", "error", R_CONSISTENCY,
                    f"Campaign “{campaign}” does not match the Traverse_Num prefix “{m.group(1)}”")

        # order and uniqueness along the traverse
        if rtype != "Fdup" and traverse != "":
            if seq is not None:
                prev = last_seq.get(traverse)
                if prev is not None and seq < prev:
                    add("Field Sequence", "error", R_ORDER,
                        f"Field Sequence {seq} goes backwards (previous on {traverse} was {prev})")
                elif prev is not None and seq == prev:
                    add("Field Sequence", "error", R_DUPLICATES, f"Field Sequence {seq} is repeated on {traverse}")
                if prev is None or seq > prev:
                    last_seq[traverse] = seq
            if point is not None:
                key = (traverse, point)
                if key in seen_point:
                    add("Point", "error", R_DUPLICATES,
                        f"Point {point} on {traverse} already used in row {seen_point[key]}")
                else:
                    seen_point[key] = excel_row

        site = row.text("SiteID")
        if site != "" and traverse != "" and point is not None:
            plain = f"{traverse}-{point}"
            padded = f"{traverse}-{point:03d}"
            if site not in (plain, padded):
                add("SiteID", "error", R_CONSISTENCY, f"SiteID “{site}” must equal Traverse_Num-Point (“{padded}”)")
        if site != "" and rtype != "Fdup":
            if site in seen_site:
                add("SiteID", "error", R_DUPLICATES, f"SiteID {site} already used in row {seen_site[site]}")
            else:
                seen_site[site] = excel_row

        if gps is not None and rtype != "Fdup":
            other = gps_site.get(gps)
            if other is not None and other != site:
                add("GPS_Point", "error", R_DUPLICATES, f"GPS_Point {gps} is already used for site {other}")
            else:
                gps_site[gps] = site
            if last_gps is not None and gps < last_gps:
                add("GPS_Point", "warning", R_ORDER, f"GPS_Point {gps} is lower than the previous one ({last_gps})")
            last_gps = gps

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
                    add("SampleID", "error", R_DUPLICATES, f"SampleID {sample_text} already used in row {first}")
                else:
                    seen_sample[sample_text] = excel_row
                sample_ids.setdefault(sample_text, []).append(row.res)
                if last_sample_id is not None and n != last_sample_id + 1 and first is None:
                    add("SampleID", "warning", R_GAPS, f"SampleID jumps from {last_sample_id} to {n}; explain the gap")
                last_sample_id = n
                # QAQC insertion positions inside each cycle of SampleIDs
                q = S["qaqc"]
                pos = n % q["cycle"]
                fdup_due = q["fdupEvery"] > 0 and n % q["fdupEvery"] == 0
                std_text = ", ".join(str(x) for x in q["stdPositions"])
                if rtype is not None:
                    if pos in q["blankPositions"] and rtype != "Blank":
                        add("SampleType", "warning", R_QAQC,
                            f"SampleID {n} is position {pos} of a {q['cycle']}-sample sequence: a Blank is expected, found {rtype}")
                    if pos in q["stdPositions"] and rtype != "STD":
                        add("SampleType", "warning", R_QAQC,
                            f"SampleID {n} is position {pos} of a {q['cycle']}-sample sequence: a STD is expected, found {rtype}")
                    if fdup_due and rtype != "Fdup":
                        add("SampleType", "warning", R_QAQC,
                            f"SampleID {n} is a multiple of {q['fdupEvery']}: a Fdup is expected, found {rtype}")
                    if rtype == "STD" and q["stdPositions"] and pos not in q["stdPositions"]:
                        add("SampleType", "warning", R_QAQC,
                            f"STD at SampleID {n}: standards are expected at positions {std_text} of each {q['cycle']}")
                    if rtype == "Fdup" and q["fdupEvery"] > 0 and not fdup_due:
                        add("SampleType", "warning", R_QAQC,
                            f"Fdup at SampleID {n}: field duplicates are expected at every multiple of {q['fdupEvery']}")

        # SampleDate
        date_cell = row.get("SampleDate")
        sdate = None
        if not is_blank(date_cell):
            if not date_cell[1] or not isinstance(date_cell[0], (int, float)):
                add("SampleDate", "error", R_FORMAT, "SampleDate must be a real Excel date (dd/mm/yyyy), not text")
            else:
                sdate = int(date_cell[0] // 1)
                if sdate > today:
                    add("SampleDate", "error", R_RANGE, f"SampleDate {format_serial(sdate)} is in the future")
                if ref_date is not None and sdate != ref_date:
                    add("SampleDate", "error", R_FILE_VS_DATA,
                        f"SampleDate {format_serial(sdate)} differs from the {ref_source} ({format_serial(ref_date)})")
                if traverse != "" and rtype != "Fdup":
                    prev = last_date.get(traverse)
                    if prev is not None and sdate < prev:
                        add("SampleDate", "error", R_ORDER,
                            f"SampleDate {format_serial(sdate)} is before the previous station on {traverse} ({format_serial(prev)})")
                    elif sdate <= today:
                        last_date[traverse] = sdate

        geo = row.text("Geologist")
        if (sdate is not None and geo == "" and "Geologist" in col_index
                and not any(it["column"] == label_of("Geologist") for it in row.res["issues"])):
            add("Geologist", "error", R_REQUIRED, "Geologist is required when SampleDate is filled")
        if geo != "" and ref_geo and geo.upper() != ref_geo:
            add("Geologist", "error", R_FILE_VS_DATA, f"Geologist {geo} differs from the {ref_source} ({ref_geo})")

        # code lists (dropdown lists); an empty list is not checked
        for col in keys:
            code_list = S["lists"].get(col)
            v = row.text(col)
            if col == "SampleType" or not code_list or v == "" or v in code_list:
                continue
            hit = next((c for c in code_list if squeeze(c) == squeeze(v)), None)
            add(col, "error", R_CODE_LIST,
                f"{col} “{v}” must be written exactly “{hit}”" if hit else f"{col} “{v}” is not in the code list")

        # ranges
        if depth is not None and (depth < L["depthMin"] or depth > L["depthMax"]):
            add("SampleDepth_cm", "warning", R_RANGE,
                f"SampleDepth_cm {depth} is outside the {L['depthMin']}–{L['depthMax']} cm protocol range")
        if weight is not None:
            if weight <= 0:
                add("SampleWeight_kg", "error", R_FORMAT, "SampleWeight_kg must be greater than 0")
            elif weight < L["weightMin"]:
                add("SampleWeight_kg", "warning", R_RANGE,
                    f"SampleWeight_kg {fmt_num(weight)} is below the expected {L['weightMin']} kg")
            elif weight > L["weightMax"]:
                add("SampleWeight_kg", "warning", R_RANGE,
                    f"SampleWeight_kg {fmt_num(weight)} looks too high; check the unit is kg, not g")
        if thick is not None:
            if thick < L["thickMin"] or thick > L["thickMax"]:
                add("RegoThick_cm", "warning", R_RANGE,
                    f"RegoThick_cm {thick} is outside the {L['thickMin']}–{L['thickMax']} cm range")
            elif L["thickStep"] > 0 and thick % L["thickStep"] != 0:
                add("RegoThick_cm", "warning", R_RANGE, f"RegoThick_cm {thick} is not a {L['thickStep']} cm step")

        if z is not None and (z < L["zMin"] or z > L["zMax"]):
            add("Z_m", "warning", R_RANGE, f"Z_m {fmt_num(z)} is outside the {L['zMin']}–{L['zMax']} m range")

        # coordinates
        def coord(col, n, want):
            if n is not None and digits(n) != want:
                add(col, "error", R_FORMAT, f"{col} must have {want} digits before the decimal point (UTM metres)")

        e_digits, n_digits = L["eastingDigits"], L["northingDigits"]
        if e_digits != n_digits and x is not None and y is not None and digits(x) == n_digits and digits(y) == e_digits:
            add("X_mE", "error", R_FORMAT, "X_mE and Y_mN look swapped")
        else:
            coord("X_mE", x, e_digits)
            coord("Y_mN", y, n_digits)
        if (e_digits != n_digits and plx is not None and ply is not None
                and digits(plx) == n_digits and digits(ply) == e_digits):
            add("PL-X_mE", "error", R_FORMAT, "PL-X_mE and PL-Y_mN look swapped")
        else:
            coord("PL-X_mE", plx, e_digits)
            coord("PL-Y_mN", ply, n_digits)

        # 4. planned vs actual
        if plx is not None and ply is not None and x is not None and y is not None:
            d = ((x - plx) ** 2 + (y - ply) ** 2) ** 0.5
            if d >= L["maxDistance"]:
                add("X_mE", "error", R_DISTANCE,
                    f"Actual position is {fmt_num(d)} m from the planned point (must be less than {L['maxDistance']} m)")
            elif d > L["warnDistance"]:
                add("X_mE", "warning", R_DISTANCE,
                    f"Actual position is {fmt_num(d)} m from the planned point (investigate above {L['warnDistance']} m)")

        datum = row.text("Datum_Zone")
        if datum != "" and not S["lists"].get("Datum_Zone") and not re.fullmatch(r"[0-9]{1,2}[NS]", datum):
            add("Datum_Zone", "error", R_FORMAT, f"Datum_Zone “{datum}” must look like 29N")

        # field duplicate vs parent
        if rtype == "Fdup":
            parent = by_site.get(site) if site != "" else None
            if parent is None and i > 0 and rows[i - 1].type == "SOF":
                parent = rows[i - 1]
            if parent is None:
                add("SampleType", "error", R_FDUP, "No parent sample found for this field duplicate (same SiteID)")
            else:
                for col in keys:
                    if col in FDUP_SKIP or col not in col_index:
                        continue
                    a, b = row.get(col), parent.get(col)
                    na, nb = to_number(a), to_number(b)
                    if na is not None and nb is not None:
                        same = na == nb
                    else:
                        same = display(a).strip() == display(b).strip()
                    if not same:
                        add(col, "error", R_FDUP,
                            f"{col} “{display(a)}” differs from the parent sample (“{display(b)}”, row {parent.res['row']})")
                pw = parent.num("SampleWeight_kg")
                if weight is not None and pw is not None and pw > 0 and abs(weight - pw) / pw > L["fdupWeightTolerancePct"] / 100:
                    add("SampleWeight_kg", "warning", R_FDUP,
                        f"Weight {fmt_num(weight)} kg is not close to the parent ({fmt_num(pw)} kg)")

    # batch consistency
    programme = most_common([r.text("Programme") for r in rows])
    datum_mode = most_common([r.text("Datum_Zone") for r in rows])
    by_traverse = {}
    for row in rows:
        p = row.text("Programme")
        if p != "" and p != programme:
            row.add("Programme", "error", R_CONSISTENCY,
                    f"Programme “{p}” differs from the rest of the batch (“{programme}”)")
        d = row.text("Datum_Zone")
        if d != "" and d != datum_mode:
            row.add("Datum_Zone", "error", R_CONSISTENCY,
                    f"Datum_Zone “{d}” differs from the rest of the sheet (“{datum_mode}”)")
        t = row.text("Traverse_Num")
        if t != "":
            by_traverse.setdefault(t, []).append(row)
    for traverse, members in by_traverse.items():
        for col in ("Priority", "Permit Num"):
            mode = most_common([r.text(col) for r in members])
            for row in members:
                v = row.text(col)
                if v != "" and v != mode:
                    row.add(col, "error", R_CONSISTENCY,
                            f"{col} “{v}” differs from the rest of traverse {traverse} (“{mode}”)")
        if meta["line"].strip() and not line_contains_traverse(meta["line"], traverse):
            file_issue("warning", R_FILE_VS_DATA,
                       f"Traverse {traverse} is in the data but not in the sheet header line (“{meta['line']}”)", traverse)
        stations = []
        for r in members:
            if r.type == "Fdup":
                continue
            p, px, py = r.num("Point"), r.num("PL-X_mE"), r.num("PL-Y_mN")
            if p is not None and px is not None and py is not None:
                stations.append((p, px, py, r))
        stations.sort(key=lambda s: s[0])
        steps = []
        for k in range(1, len(stations)):
            a, b = stations[k - 1], stations[k]
            if b[0] == a[0]:
                continue
            steps.append((b[3], (((b[1] - a[1]) ** 2 + (b[2] - a[2]) ** 2) ** 0.5) / (b[0] - a[0])))
        if len(steps) >= 3:
            mode = int(most_common([str(int(s[1] + 0.5)) for s in steps]))
            for r, step in steps:
                if abs(step - mode) > L["spacingTolerance"]:
                    r.add("PL-X_mE", "warning", R_SPACING,
                          f"Planned spacing to the previous point is {fmt_num(step)} m per point; the rest of {traverse} is {mode} m")

    result["rows"] = [r.res for r in rows]
    if not result["permit"]:
        result["permit"] = most_common([r.text("Permit Num") for r in rows])
    if not result["geologist"]:
        result["geologist"] = most_common([r.text("Geologist") for r in rows])
    if not result["date"] and parsed["date"] is not None:
        result["date"] = format_serial(parsed["date"])
    # how many things the column header check looks at: each column name, plus the row they are in
    result["header_units"] = len(columns) + 1
    return result, sample_ids


def to_pct(share):
    return math.floor(share * 10000 + 0.5) / 100


def scores(setup_checks, setup_lost, cells_checked, cells_with_errors, cells_with_warnings):
    """The three scores (0-100) from the counts; used for one sheet and for any group of sheets."""
    warning = S["accuracy"]["warningWeightPct"] / 100
    weight = S["accuracy"]["setupWeightPct"] / 100
    setup = None if setup_checks == 0 else 1 - setup_lost / setup_checks
    data = None if cells_checked == 0 else 1 - (cells_with_errors + warning * cells_with_warnings) / cells_checked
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
    """Totals of any group of sheets. The scores are pooled (every check and every cell counts once)."""
    def total(key):
        return sum(r[key] for r in results)

    out = {
        "files": len({r["file"] for r in results}), "sheets": len(results), "rows": total("row_count"),
        "rows_with_errors": total("rows_with_errors"), "errors": total("errors"), "warnings": total("warnings"),
    }
    out.update(scores(total("setup_checks"), total("setup_lost"), total("cells_checked"),
                      total("cells_with_errors"), total("cells_with_warnings")))
    return out


def by_geologist(results):
    """One line per geologist, for comparing performance."""
    groups = {}
    for r in results:
        groups.setdefault(r["geologist"] or "—", []).append(r)
    return [dict(totals(groups[name]), geologist=name) for name in sorted(groups)]


def rating(accuracy):
    a = S["accuracy"]
    return "good" if accuracy >= a["goodFrom"] else "fair" if accuracy >= a["fairFrom"] else "poor"


def accuracy_note():
    a = S["accuracy"]
    return (f"Accuracy = {num_text(a['setupWeightPct'])}% file setup (file name, sheet name, column names, file name vs data) + "
            f"{num_text(100 - a['setupWeightPct'])}% data (cells filled in or required that have no error). "
            f"A warning costs {num_text(a['warningWeightPct'])}% of an error.")


def plural(n, word):
    return f"{n} {word}{'' if n == 1 else 's'}"


def finalize(result):
    cells_checked = error_cells = warning_cells = 0
    errors = warnings = rows_with_errors = 0
    groups = {}

    def group(rule):
        return groups.setdefault(rule, {"errors": 0, "warnings": 0, "rows": set(), "columns": {}, "messages": []})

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
        # the worst issue of each cell decides what the cell costs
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
    # file setup: one point per check that is switched on; column names lose a share of their point per wrong name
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
            setup_lost += min(1, (g["errors"] + warning_cost * g["warnings"]) / result["header_units"])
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
            text += " (" + ", ".join(f"{c} {n}" for c, n in cols[:6]) + (", …" if len(cols) > 6 else "") + ")"
        if g["messages"]:
            more = f"; +{len(g['messages']) - 4} more" if len(g["messages"]) > 4 else ""
            text += " — " + "; ".join(g["messages"][:4]) + more
        return ("fail" if g["errors"] > 0 else "warn", text)

    # with no data rows there is nothing to compare, so do not report these as passed
    checks = [describe(rule) for rule in HEADLINE_RULES
              if result["rows"] or rule in groups or rule not in (R_FILE_VS_DATA, R_DISTANCE)]
    other_issues = False
    for rule in ALL_RULES:
        if rule not in HEADLINE_RULES and rule in groups:
            checks.append(describe(rule))
            other_issues = True
    if not other_issues and result["rows"]:
        checks.append(("pass", "All other field checks: OK"))
    if not result["rows"]:
        checks.append(("warn", "No data rows found under the column names"))
    result["checks"] = checks
    return result


def read_workbook_cells(file_path):
    """Return [(sheet_name, rows)] where rows[0] is Excel row 1 and each cell is (value, is_date)."""
    sheets = []
    wb = load_workbook(file_path, read_only=True, data_only=True)
    try:
        for name in wb.sheetnames:
            ws = wb[name]
            rows = [[to_cell(v) for v in row[:80]] for row in ws.iter_rows(values_only=True)]
            sheets.append((name, rows))
    finally:
        wb.close()
    return sheets


def validate_workbooks(workbooks, today=None, settings=None):
    """workbooks: [(file_name, [(sheet_name, rows)])]. Returns one result per sheet holding data."""
    global S
    S = settings or DEFAULT_SETTINGS

    def push(issues, issue):
        severity = apply_mode(issue["rule"], issue["severity"])
        if severity is not None:
            issue["severity"] = severity
            issues.append(issue)

    if today is None:
        today = (date.today() - EXCEL_EPOCH).days
    drafts = []
    for file_name, sheets in workbooks:
        parsed = parse_file_name(file_name)
        found = False
        for sheet_name, rows in sheets:
            header_idx = find_header_row(rows)
            if header_idx is None:
                continue
            found = True
            drafts.append(validate_sheet(file_name, parsed, sheet_name, rows, header_idx, today))
        if not found:
            result = empty_result(file_name, "—")
            if not parsed["standard"]:
                push(result["file_issues"], make_issue(None, None, "error", R_FILE_NAME, parsed["reason"], file_name))
            push(result["file_issues"], make_issue(
                None, None, "error", R_HEADERS,
                "No sheet with the Num and Programme column names was found in this file"))
            push(result["file_issues"], make_issue(
                None, None, "error", R_SHEET_NAME,
                f"No sheet holding data; the data sheet must be named “{S['sheetName']}”",
                ", ".join(name for name, _ in sheets)))
            drafts.append((result, {}))  # header_units stays 1: the whole column check is lost
    # SampleID must be unique across the whole batch
    seen = {}
    for result, sample_ids in drafts:
        for sample_id, rows in sample_ids.items():
            seen.setdefault(sample_id, []).append((result, rows))
    for sample_id, places in seen.items():
        if len(places) < 2:
            continue
        for result, rows in places:
            others = ", ".join(f"{r['file']} / {r['sheet']}" for r, _ in places if r is not result)
            for row in rows:
                push(row["issues"], make_issue(row["row"], label_of("SampleID"), "error", R_DUPLICATES,
                                               f"SampleID {sample_id} is also used in {others}", sample_id))
    return [finalize(result) for result, _ in drafts]


# =====================================================
# VALIDATION REPORT
# =====================================================

# Report palette: the same greens, cream and status colours as the web app.
C_PRIMARY, C_ON_PRIMARY, C_ON_PRIMARY_MUTED = "1F4A33", "FFFFFF", "C9D8CE"
C_CREAM, C_BAND, C_BORDER, C_TEXT, C_MUTED = "F8F5EE", "EDE8DC", "DAD4C5", "22302A", "6B6F63"
TONES = {"error": ("F6D5D2", "9B1C1C"), "warning": ("FBEFC9", "7A5200"), "ok": ("D5EBDC", "1F6B3B")}
MARK = {"pass": "✔", "warn": "!", "fail": "✖"}
MARK_TONE = {"pass": "ok", "warn": "warning", "fail": "error"}


def _solid(color):
    return PatternFill("solid", start_color=color)


def _accuracy_tone(accuracy):
    return TONES[{"good": "ok", "fair": "warning", "poor": "error"}[rating(accuracy)]]


def _score(ws, row, column, value, bold=False):
    """A score cell: a percentage, coloured by its rating."""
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
        cell.font = (Font(bold=True, size=18, color=C_ON_PRIMARY) if r == 1
                     else Font(size=10, color=C_ON_PRIMARY_MUTED))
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
        cell.alignment = Alignment(vertical="top", horizontal="left", wrap_text=(c == wrap), indent=1 if c == 1 else 0)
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
    """The bullet list of checks, with a coloured mark per line when openpyxl supports rich text."""
    plain = "\n".join(f"{MARK[s]}  {text}" for s, text in checks)
    try:
        from openpyxl.cell.rich_text import CellRichText, TextBlock
        from openpyxl.cell.text import InlineFont
    except ImportError:
        return plain
    parts = []
    for n, (status, text) in enumerate(checks):
        parts.append(TextBlock(InlineFont(b=True, color=TONES[MARK_TONE[status]][1]), f"{MARK[status]}  "))
        parts.append(TextBlock(InlineFont(color=C_TEXT), text + ("\n" if n < len(checks) - 1 else "")))
    return CellRichText(*parts)


def write_validation_report(results, report_file):
    wb = Workbook()
    t = totals(results)
    files, rows_total, rows_bad = t["files"], t["rows"], t["rows_with_errors"]
    errors, warnings = t["errors"], t["warnings"]
    stamp = datetime.now().strftime("%d/%m/%Y %H:%M")

    # ---- Summary
    ws = wb.active
    ws.title = "Summary"
    ws.sheet_properties.tabColor = C_PRIMARY
    widths = [48, 12, 10, 11, 12, 30, 13, 13, 13, 12, 12, 12, 12, 120]
    for i, width in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(i)].width = width
    _banner(ws, "Field Data Validation Report",
            f"Generated {stamp}  ·  {files} file(s)  ·  {len(results)} sheet(s)", len(widths))
    tiles = [
        ("Files", files, None), ("Sheets", len(results), None), ("Rows", rows_total, None),
        ("Rows with errors", rows_bad, TONES["error"] if rows_bad else None),
        ("Errors", errors, TONES["error"] if errors else None),
        ("Warnings", warnings, TONES["warning"] if warnings else None),
    ] + [
        (label, "n/a" if value is None else value / 100, None if value is None else _accuracy_tone(value))
        for label, value in (("File setup", t["setup_score"]), ("Data", t["data_score"]),
                             ("Overall accuracy", t["accuracy"]))
    ]
    for i, (label, value, tone) in enumerate(tiles, start=1):
        top = ws.cell(4, i, label.upper())
        top.font = Font(size=8, bold=True, color=C_MUTED)
        top.fill = _solid(tone[0] if tone else C_CREAM)
        top.alignment = Alignment(indent=1, vertical="bottom", wrap_text=True)
        cell = ws.cell(5, i, value)
        if i > 6 and value != "n/a":
            cell.number_format = "0.00%"
        cell.font = Font(size=16 if i < 7 else 14, bold=True, color=tone[1] if tone else C_TEXT)
        cell.fill = _solid(tone[0] if tone else C_CREAM)
        cell.alignment = Alignment(indent=1, horizontal="left", vertical="center")
    ws.row_dimensions[4].height = 24
    ws.row_dimensions[5].height = 30
    note = ws.cell(6, 1, accuracy_note())
    note.font = Font(size=9, italic=True, color=C_MUTED)
    note.alignment = Alignment(indent=1, vertical="center")
    ws.row_dimensions[6].height = 20
    _header(ws, 7, ["File name", "Sheet", "Permit", "Geologist", "Date", "Line", "Rows", "Rows with errors",
                    "Errors", "Warnings", "File setup", "Data", "Accuracy", "Validations"])
    for n, r in enumerate(results):
        row = 8 + n
        values = [r["file"], r["sheet"], r["permit"], r["geologist"], r["date"], r["line"], r["row_count"],
                  r["rows_with_errors"], r["errors"], r["warnings"]]
        for c, value in enumerate(values, start=1):
            ws.cell(row, c, value)
        ws.cell(row, 14).value = _checks_cell(r["checks"])
        ws.cell(row, 1).font = Font(bold=True, color=C_TEXT)
        if r["errors"] > 0:
            ws.cell(row, 9).font = Font(bold=True, color=TONES["error"][1])
        if r["warnings"] > 0:
            ws.cell(row, 10).font = Font(bold=True, color=TONES["warning"][1])
        _body(ws, row, len(widths), 14, False)
        _score(ws, row, 11, r["setup_score"])
        _score(ws, row, 12, r["data_score"])
        _score(ws, row, 13, r["accuracy"], bold=True)
        ws.cell(row, 1).alignment = Alignment(vertical="top", wrap_text=True, indent=1)
        ws.cell(row, 6).alignment = Alignment(vertical="top", wrap_text=True)
        ws.row_dimensions[row].height = max(34, 15 * _line_count("\n".join(t for _, t in r["checks"]), 125) + 6)
    ws.freeze_panes = "A8"

    # ---- By geologist
    geo_sheet = wb.create_sheet("By geologist")
    geo_sheet.sheet_properties.tabColor = TONES["ok"][1]
    g_widths = [18, 10, 10, 10, 16, 10, 12, 13, 13, 13]
    for i, width in enumerate(g_widths, start=1):
        geo_sheet.column_dimensions[get_column_letter(i)].width = width
    geologists = by_geologist(results)
    _banner(geo_sheet, "By geologist",
            f"{len(geologists)} geologist(s)  ·  scores pooled over all their sheets", len(g_widths))
    geo_note = geo_sheet.cell(5 + len(geologists), 1, accuracy_note())
    geo_note.font = Font(size=9, italic=True, color=C_MUTED)
    _header(geo_sheet, 3, ["Geologist", "Files", "Sheets", "Rows", "Rows with errors", "Errors", "Warnings",
                           "File setup", "Data", "Accuracy"])
    for n, g in enumerate(geologists):
        row = 4 + n
        values = [g["geologist"], g["files"], g["sheets"], g["rows"], g["rows_with_errors"], g["errors"], g["warnings"]]
        for c, value in enumerate(values, start=1):
            geo_sheet.cell(row, c, value)
        geo_sheet.cell(row, 1).font = Font(bold=True, color=C_TEXT)
        _body(geo_sheet, row, len(g_widths), 0, n % 2 == 1)
        _score(geo_sheet, row, 8, g["setup_score"])
        _score(geo_sheet, row, 9, g["data_score"])
        _score(geo_sheet, row, 10, g["accuracy"], bold=True)
        geo_sheet.row_dimensions[row].height = 20
    geo_sheet.freeze_panes = "A4"

    # ---- Row by row and Issues
    row_sheet = wb.create_sheet("Row by row")
    row_sheet.sheet_properties.tabColor = "B8860B"
    r_widths = [48, 12, 10, 8, 18, 12, 12, 11, 8, 10, 120]
    for i, width in enumerate(r_widths, start=1):
        row_sheet.column_dimensions[get_column_letter(i)].width = width
    _banner(row_sheet, "Row by row", f"{rows_total} data row(s)  ·  {rows_bad} with errors", len(r_widths))
    _header(row_sheet, 3, ["File name", "Sheet", "Excel row", "Num", "SiteID", "SampleID", "SampleType", "Status",
                           "Errors", "Warnings", "Issues"])
    issue_sheet = wb.create_sheet("Issues")
    issue_sheet.sheet_properties.tabColor = TONES["error"][1]
    i_widths = [48, 12, 10, 18, 11, 30, 90, 24]
    for i, width in enumerate(i_widths, start=1):
        issue_sheet.column_dimensions[get_column_letter(i)].width = width
    _banner(issue_sheet, "Issues", f"{errors} error(s)  ·  {warnings} warning(s)", len(i_widths))
    _header(issue_sheet, 3, ["File name", "Sheet", "Excel row", "Column", "Severity", "Check", "Message", "Value"])

    rr = ir = 4

    def add_issue(r, excel_row, i):
        nonlocal ir
        values = [r["file"], r["sheet"], excel_row, i["column"] or "",
                  "Error" if i["severity"] == "error" else "Warning", i["rule"], i["message"], i["value"]]
        for c, value in enumerate(values, start=1):
            issue_sheet.cell(ir, c, value)
        _pill(issue_sheet.cell(ir, 5), TONES[i["severity"]])
        _body(issue_sheet, ir, len(i_widths), 7, ir % 2 == 1)
        issue_sheet.row_dimensions[ir].height = max(18, 15 * _line_count(i["message"], 95) + 3)
        ir += 1

    for r in results:
        for i in r["file_issues"]:
            add_issue(r, None, i)
        for row in r["rows"]:
            status = "Error" if row["errors"] > 0 else "Warning" if row["warnings"] > 0 else "OK"
            text = "\n".join(f"• {i['message']}" for i in row["issues"])
            values = [r["file"], r["sheet"], row["row"], row["num"], row["site"], row["sample"], row["type"],
                      status, row["errors"], row["warnings"], text]
            for c, value in enumerate(values, start=1):
                row_sheet.cell(rr, c, value)
            _pill(row_sheet.cell(rr, 8), TONES[status.lower()])
            _body(row_sheet, rr, len(r_widths), 11, rr % 2 == 1)
            row_sheet.row_dimensions[rr].height = max(18, 15 * _line_count(text, 125) + 3)
            rr += 1
            for i in row["issues"]:
                add_issue(r, row["row"], i)
    row_sheet.freeze_panes = "A4"
    issue_sheet.freeze_panes = "A4"
    row_sheet.auto_filter.ref = f"A3:{get_column_letter(len(r_widths))}{max(3, rr - 1)}"
    issue_sheet.auto_filter.ref = f"A3:{get_column_letter(len(i_widths))}{max(3, ir - 1)}"
    wb.save(report_file)


def is_field_capture_file(name, settings):
    title = normalize(settings["fileName"]["title"])
    return (bool(DAILY_FILE_PATTERN.match(name)) or "FIELDDATACAPTURE" in normalize(name)
            or (title != "" and title in normalize(name)))


def find_settings(root_path, explicit=None):
    candidates = [Path(explicit)] if explicit else [
        root_path / SETTINGS_FILE_NAME, Path(__file__).resolve().parent / SETTINGS_FILE_NAME]
    for candidate in candidates:
        if candidate.exists():
            print(f"Settings: {candidate}")
            return load_settings(candidate)
    if explicit:
        raise SystemExit(f"Settings file not found: {explicit}")
    print("Settings: built-in defaults (no validation_settings.json found)")
    return DEFAULT_SETTINGS


def run_validation(root_path, skip_paths, settings_path=None):
    report_file = root_path / VALIDATION_REPORT_NAME
    print("\n" + "=" * 60)
    print("VALIDATION")
    print("=" * 60)
    settings = find_settings(root_path, settings_path)
    workbooks = []
    for file in sorted(root_path.rglob("*.xlsx")):
        if file.name.startswith("~$") or "ARCH" in str(file.parent).upper():
            continue
        if file.resolve() in skip_paths or file.resolve() == report_file.resolve():
            continue
        if not is_field_capture_file(file.name, settings):
            continue
        if TARGET_DATES and file.name[:8] not in {d.strip() for d in TARGET_DATES}:
            continue
        try:
            workbooks.append((file.name, read_workbook_cells(file)))
        except Exception as e:
            print(f"   Could not open {file.name} for validation: {e}")

    if not workbooks:
        print("No Field Data Capture files found to validate.")
        return
    results = validate_workbooks(workbooks, settings=settings)
    for r in results:
        def pct(v):
            return "n/a" if v is None else f"{v:.2f}%"

        print(f"\n{r['file']}  [{r['sheet']}]  permit {r['permit']}  geo {r['geologist']}  "
              f"rows {r['row_count']}  errors {r['errors']}  warnings {r['warnings']}  "
              f"file setup {pct(r['setup_score'])}  data {pct(r['data_score'])}  accuracy {pct(r['accuracy'])}")
        for status, text in r["checks"]:
            print(f"   {MARK[status]} {text}")
    print("\n" + accuracy_note())
    for g in by_geologist(results):
        print(f"   {g['geologist']}: {g['sheets']} sheet(s), {g['rows']} rows, accuracy "
              + ("n/a" if g["accuracy"] is None else f"{g['accuracy']:.2f}%"))
    write_validation_report(results, report_file)
    print(f"\nValidation report: {report_file}")


# =====================================================
# MAIN
# =====================================================

def main():
    root_path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(ROOT_FOLDER)
    output_file = root_path / OUTPUT_FILE_NAME
    cache_data_file = root_path / CACHE_DATA_NAME
    cache_meta_file = root_path / CACHE_META_NAME
    output_resolved = output_file.resolve()
    cache_data_resolved = cache_data_file.resolve()

    normalized_target_dates = {d.strip() for d in TARGET_DATES}
    normalized_projects = {normalize(p) for p in PROJECT_CODES}

    cached_meta, cached_df = load_cache(cache_meta_file, cache_data_file)
    updated_meta = {}
    frames_to_combine = []

    matched_files = []
    for file in sorted(root_path.rglob("*.xlsx")):
        if file.name.startswith("~$"):
            continue

        if "ARCH" in str(file.parent).upper():
            continue

        resolved = file.resolve()
        if resolved == output_resolved or resolved == cache_data_resolved:
            continue

        meta = parse_daily_filename(file.name)
        if meta is None:
            continue

        if normalized_target_dates and meta["raw_date"] not in normalized_target_dates:
            continue

        if normalized_projects and normalize(meta["project_code"] or "") not in normalized_projects:
            continue

        matched_files.append((file, meta))

    print(f"\nFound {len(matched_files)} matching daily Field Data Capture files.")

    unchanged_keys = []
    files_to_parse = []

    for file, meta in matched_files:
        stat = file.stat()
        file_key = str(file.resolve())
        fingerprint = {
            "size": stat.st_size,
            "mtime_ns": stat.st_mtime_ns,
            "meta": meta,
        }

        if USE_INCREMENTAL_CACHE and cached_meta.get(file_key) == fingerprint:
            unchanged_keys.append(file_key)
            updated_meta[file_key] = fingerprint
        else:
            files_to_parse.append((file, meta, file_key, fingerprint))

    if USE_INCREMENTAL_CACHE and cached_df is not None and not cached_df.empty:
        if unchanged_keys and "SOURCE_PATH" in cached_df.columns:
            kept_df = cached_df[cached_df["SOURCE_PATH"].isin(unchanged_keys)]
            if not kept_df.empty:
                frames_to_combine.append(kept_df)
                print(f"Reused cached rows from {len(unchanged_keys)} unchanged file(s).")

    print(f"Parsing {len(files_to_parse)} new/modified file(s)...")

    for i, (file, meta, file_key, fingerprint) in enumerate(files_to_parse, start=1):
        print(f"\n[{i}/{len(files_to_parse)}] Processing: {file.name}")
        print(
            f"   Date: {meta['file_date']} | "
            f"Project: {meta['project_code']} | Suffix: {meta['file_suffix']}"
        )

        try:
            sheet_headers = detect_sheets_and_headers(file, max_rows=MAX_HEADER_SCAN_ROWS)
            if not sheet_headers:
                print("   No sheets with NUM and PROGRAMME headers found.")
                updated_meta[file_key] = fingerprint
                continue

            file_frames = []
            for sheet_name, header_row in sheet_headers.items():
                try:
                    df = pd.read_excel(
                        file,
                        sheet_name=sheet_name,
                        header=header_row,
                    )

                    df.columns = [normalize(c) for c in df.columns]

                    if "NUM" not in df.columns or "PROGRAMME" not in df.columns:
                        continue

                    # Remove duplicated header rows and empty rows
                    df = df[df["NUM"].astype(str).apply(normalize) != "NUM"]
                    df = df.dropna(how="all")
                    df = df[
                        ~(
                            df["NUM"].isna()
                            & df["PROGRAMME"].isna()
                        )
                    ]

                    if df.empty:
                        continue

                    df["FILE_DATE"] = meta["file_date"]
                    df["PROJECT_CODE"] = meta["project_code"]
                    df["FILE_SUFFIX"] = meta["file_suffix"]
                    df["SOURCE_FILE"] = file.name
                    df["SOURCE_FOLDER"] = str(file.parent)
                    df["SOURCE_PATH"] = file_key
                    df["SHEET_NAME"] = sheet_name

                    file_frames.append(df)
                    print(f"   Added sheet '{sheet_name}' ({len(df)} rows)")

                except Exception as e:
                    print(f"   Error in sheet '{sheet_name}': {e}")

            if file_frames:
                frames_to_combine.extend(file_frames)

            updated_meta[file_key] = fingerprint

        except Exception as e:
            print(f"   Error opening {file.name}: {e}")

    if frames_to_combine:
        final_df = pd.concat(frames_to_combine, ignore_index=True, sort=False)
        save_cache(updated_meta, final_df, cache_meta_file, cache_data_file)

        # Drop internal tracking column before exporting final Excel workbook
        export_df = final_df.drop(columns=["SOURCE_PATH"], errors="ignore")
        export_df.to_excel(output_file, index=False)

        print("\n" + "=" * 60)
        print("COMPLETED SUCCESSFULLY")
        print("=" * 60)
        print(f"Rows Combined : {len(export_df):,}")
        print(f"Output File   : {output_file}")
    else:
        print("\n" + "=" * 60)
        print("NO VALID SHEETS FOUND")
        print("=" * 60)

    run_validation(root_path, {output_resolved, cache_data_resolved}, sys.argv[2] if len(sys.argv) > 2 else None)


if __name__ == "__main__":
    main()
