// The data-entry sheet: shared values sit once in the sheet header, one row per sample.
// Pure (no Excel or browser APIs) so it can be unit-tested; Excel writing lives in ./excel.ts.
import {
  TYPES,
  dateToSerial,
  findHeaderRow,
  formatSerial,
  norm,
  type Cell,
  type FileInput,
  type Settings,
  type SheetInput,
} from "@/lib/validation/engine";

export type EntryRow = Record<string, string>;
export interface EntrySheet {
  /** values shared by every sample, by column key */
  header: EntryRow;
  /** column keys that are typed once in the header instead of on each row */
  shared: string[];
  grid: string;
  page: string;
  rows: EntryRow[];
}

/** Columns that usually hold one value for the whole day. */
export const SHARED_CANDIDATES = [
  "Programme",
  "Campaign",
  "Priority",
  "Target",
  "Permit Num",
  "SampleDate",
  "Datum_Zone",
  "Geologist",
];
const DEFAULT_SHARED = [
  "Programme",
  "Priority",
  "Permit Num",
  "SampleDate",
  "Datum_Zone",
  "Geologist",
];
/** Columns that count up from one sample to the next. */
export const SERIES_KEYS = ["Num", "GPS_Point", "Field Sequence", "Point", "SampleID"];
const NOT_COPIED = ["PL-X_mE", "PL-Y_mN", "X_mE", "Y_mN", "Z_m", "SiteDescription"];
const QAQC_TYPES = ["FDUP", "STD", "BLANK"];
export const NOTES_KEY = "SiteDescription";
export const NUMERIC_KEYS = [
  "Num",
  "GPS_Point",
  "Permit Num",
  "Field Sequence",
  "Point",
  "SampleID",
  "SampleDepth_cm",
  "SampleWeight_kg",
  "PL-X_mE",
  "PL-Y_mN",
  "X_mE",
  "Y_mN",
  "Z_m",
  "RegoThick_cm",
];
/** The choices offered for a column: its drop-down list from the settings, or the sample types. */
export const choicesFor = (settings: Settings, key: string): string[] =>
  key === "SampleType" ? [...TYPES] : (settings.lists[key] ?? []);

const SECTION_OF: Record<string, string> = {
  "PL-X_mE": "Planned",
  "PL-Y_mN": "Planned",
  X_mE: "Actual",
  Y_mN: "Actual",
  Z_m: "Actual",
  Datum_Zone: "Actual",
  Geologist: "Geology",
  Lithology: "Geology",
  Alteration: "Geology",
  "Rego-Regime": "Geology",
  "Rego-Type": "Geology",
  RegoThick_cm: "Geology",
  SoilColour: "Geology",
  SoilType: "Geology",
  Landform: "Geology",
  SlopeSteep: "Geology",
  SiteDescription: "Notes",
};
export const sectionOf = (key: string): string =>
  SECTION_OF[key] ?? (key.startsWith("custom_") ? "Other" : "Sample");

export interface Section {
  label: string;
  keys: string[];
}
/** Row columns in sheet order, grouped into bands of neighbouring columns of the same kind. */
export function rowSections(settings: Settings, shared: string[]): Section[] {
  const out: Section[] = [];
  for (const c of settings.columns) {
    if (shared.includes(c.key)) continue;
    const label = sectionOf(c.key);
    const last = out[out.length - 1];
    if (last && last.label === label) last.keys.push(c.key);
    else out.push({ label, keys: [c.key] });
  }
  return out;
}

export const blankRows = (n: number): EntryRow[] => Array.from({ length: n }, () => ({}));
export const rowHasData = (row: EntryRow): boolean =>
  Object.values(row).some((v) => v.trim() !== "");
const pad2 = (n: number): string => String(n).padStart(2, "0");

export function todayText(now: Date = new Date()): string {
  return `${pad2(now.getDate())}/${pad2(now.getMonth() + 1)}/${now.getFullYear()}`;
}
export function newSheet(settings: Settings, now: Date = new Date()): EntrySheet {
  const shared = DEFAULT_SHARED.filter((k) => settings.columns.some((c) => c.key === k));
  const header: EntryRow = {};
  if (shared.includes("SampleDate")) header["SampleDate"] = todayText(now);
  for (const key of shared) {
    const list = settings.lists[key] ?? [];
    if (list.length === 1 && list[0] !== undefined) header[key] = list[0];
  }
  return { header, shared, grid: "", page: "", rows: blankRows(10) };
}

/** dd/mm/yyyy (also with . or -) to an Excel day number */
export function parseDate(value: string): number | null {
  const m = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\s*$/.exec(value);
  return m ? dateToSerial(Number(m[3]), Number(m[2]), Number(m[1])) : null;
}
/** dd/mm/yyyy <-> yyyy-mm-dd, for the date picker */
export function toIsoDate(value: string): string {
  const m = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\s*$/.exec(value);
  return m ? `${m[3]}-${pad2(Number(m[2]))}-${pad2(Number(m[1]))}` : "";
}
export function fromIsoDate(value: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}

function typeIndex(row: EntryRow): number {
  const t = norm(row["SampleType"]);
  return TYPES.findIndex((x) => norm(x) === t);
}
/** R required, B must be blank, C conditional, O optional — for this row's sample type ("" when unknown). */
export function requirementFor(settings: Settings, row: EntryRow, key: string): string {
  const t = typeIndex(row);
  return t >= 0 ? (settings.requirements[key]?.[t] ?? "") : "";
}
/**
 * The rows as they are written to Excel: blank rows dropped and header values copied onto each
 * row, except where the field must stay blank for that sample type. A value typed in the row wins.
 */
export function effectiveRows(
  sheet: EntrySheet,
  settings: Settings,
): { row: EntryRow; index: number }[] {
  const out: { row: EntryRow; index: number }[] = [];
  sheet.rows.forEach((own, index) => {
    if (!rowHasData(own)) return;
    const row: EntryRow = { ...own };
    const t = typeIndex(own);
    for (const key of sheet.shared) {
      const value = (sheet.header[key] ?? "").trim();
      if (value === "" || (row[key] ?? "").trim() !== "") continue;
      if (t >= 0 && settings.requirements[key]?.[t] === "B") continue;
      row[key] = value;
    }
    out.push({ row, index });
  });
  return out;
}

function mostCommon(values: string[]): string {
  const counts = new Map<string, number>();
  let best = "";
  let bestN = 0;
  for (const v of values) {
    if (v === "") continue;
    const n = (counts.get(v) ?? 0) + 1;
    counts.set(v, n);
    if (n > bestN) {
      best = v;
      bestN = n;
    }
  }
  return best;
}
/** One value for the whole sheet: the header's, or the most common one typed in the rows. */
export function sheetValue(sheet: EntrySheet, settings: Settings, key: string): string {
  return (
    mostCommon(effectiveRows(sheet, settings).map((r) => (r.row[key] ?? "").trim())) ||
    (sheet.header[key] ?? "").trim()
  );
}

/** The standard file name for this sheet; `complete` is false while date, permit or geologist is missing. */
export function sheetFileName(
  sheet: EntrySheet,
  settings: Settings,
): { name: string; complete: boolean; missing: string[] } {
  const serial = parseDate(sheetValue(sheet, settings, "SampleDate"));
  const permit = sheetValue(sheet, settings, "Permit Num");
  const geo = sheetValue(sheet, settings, "Geologist").toUpperCase();
  const missing = [
    serial === null ? "date" : "",
    permit === "" ? "permit" : "",
    geo === "" ? "geologist" : "",
  ].filter((x) => x !== "");
  const date = serial === null ? "DDMMYYYY" : formatSerial(serial).replace(/\//g, "");
  return {
    name: `${date}_${settings.fileName.title}_${settings.fileName.permitPrefix}${permit || "0000"}_${geo || "XX"}.xlsx`,
    complete: missing.length === 0,
    missing,
  };
}

const cell = (v: string | number | null): Cell => ({ v, isDate: false });
/** Typed text as an Excel value: real dates for SampleDate, numbers for plain numbers, text otherwise. */
export function toCell(key: string, value: string): Cell {
  const v = value.trim();
  if (v === "") return cell(null);
  if (key === "SampleDate") {
    const serial = parseDate(v);
    if (serial !== null) return { v: serial, isDate: true };
  }
  if (/^-?\d+(\.\d+)?$/.test(v) && !/^-?0\d/.test(v)) return cell(Number(v));
  return cell(v);
}

/** Where each label of the line above the column names starts, as a share of the sheet width. */
const META_AT = [0, 7, 14, 22, 25, 31].map((n) => n / 33);
export function metaLine(
  sheet: EntrySheet,
  settings: Settings,
): { column: number; text: string }[] {
  const n = settings.columns.length;
  const lines = [
    ...new Set(
      effectiveRows(sheet, settings)
        .map((r) => (r.row["Traverse_Num"] ?? "").trim())
        .filter((x) => x !== ""),
    ),
  ];
  const texts = [
    `Permit Num:${sheetValue(sheet, settings, "Permit Num")}`,
    `Date:${sheetValue(sheet, settings, "SampleDate")}`,
    `Grid:${sheet.grid.trim()}`,
    `Geo:${sheetValue(sheet, settings, "Geologist").toUpperCase()}`,
    `Line : ${lines.join("/ ")}`,
    `page: ${sheet.page.trim()}`,
  ];
  const used = new Set<number>();
  return texts.map((text, i) => {
    let column = Math.min(n - 1, Math.round((META_AT[i] ?? 0) * n));
    while (used.has(column) && column < n - 1) column++;
    used.add(column);
    return { column, text };
  });
}
export const sheetTitle = (sheet: EntrySheet, settings: Settings): string =>
  `${sheetValue(sheet, settings, "Programme") || "Soil Sampling"} Sheet`;

/** The sheet as the workbook the validator reads: title, details line, column names, then the samples. */
export function toFileInput(
  sheet: EntrySheet,
  settings: Settings,
): { file: FileInput; rowIndex: number[] } {
  const n = settings.columns.length;
  const empty = (): Cell[] => Array.from({ length: n }, () => cell(null));
  const rows: Cell[][] = [];
  for (let r = 1; r < settings.headerRow; r++) {
    const line = empty();
    if (r === settings.headerRow - 1)
      for (const m of metaLine(sheet, settings)) line[m.column] = cell(m.text);
    else if (r === 1) line[Math.min(5, n - 1)] = cell(sheetTitle(sheet, settings));
    rows.push(line);
  }
  rows.push(settings.columns.map((c) => cell(c.label)));
  const rowIndex: number[] = [];
  for (const { row, index } of effectiveRows(sheet, settings)) {
    rows.push(settings.columns.map((c) => toCell(c.key, row[c.key] ?? "")));
    rowIndex.push(index);
  }
  return {
    file: {
      fileName: sheetFileName(sheet, settings).name,
      sheets: [{ name: settings.sheetName, rows }],
    },
    rowIndex,
  };
}

function cellText(c: Cell | undefined): string {
  if (!c || c.v === null) return "";
  if (c.isDate && typeof c.v === "number") return formatSerial(c.v);
  return String(c.v).trim();
}
/** Which sheet column holds each expected column: by name where it is found, else by position. */
function locateColumns(names: string[], settings: Settings): number[] {
  const wanted = settings.columns.map((c) => norm(c.label));
  const at: number[] = wanted.map((w, i) => (names[i] === w ? i : -1));
  const taken = new Set(at.filter((i) => i >= 0));
  wanted.forEach((w, i) => {
    if (at[i] !== -1) return;
    const found = names.findIndex((name, j) => name === w && !taken.has(j));
    if (found >= 0) {
      at[i] = found;
      taken.add(found);
    }
  });
  wanted.forEach((_, i) => {
    if (at[i] === -1 && !taken.has(i)) {
      at[i] = i;
      taken.add(i);
    }
  });
  return at;
}

export function pickDataSheet(
  file: FileInput,
  settings: Settings,
): { sheet: SheetInput; headerIdx: number } | null {
  const found = file.sheets
    .map((sheet) => ({ sheet, headerIdx: findHeaderRow(sheet) }))
    .filter((x): x is { sheet: SheetInput; headerIdx: number } => x.headerIdx !== null);
  return found.find((x) => x.sheet.name === settings.sheetName) ?? found[0] ?? null;
}

/** Read an imported capture sheet into the entry sheet. Returns null when no sheet holds the column names. */
export function fromFileInput(file: FileInput, settings: Settings): EntrySheet | null {
  const picked = pickDataSheet(file, settings);
  if (!picked) return null;
  const { sheet, headerIdx } = picked;
  const at = locateColumns(
    (sheet.rows[headerIdx] ?? []).map((c) => norm(c.v)),
    settings,
  );
  const rows: EntryRow[] = [];
  for (let r = headerIdx + 1; r < sheet.rows.length; r++) {
    const row: EntryRow = {};
    settings.columns.forEach((c, i) => {
      const v = cellText(sheet.rows[r]?.[at[i] ?? -1]);
      if (v !== "") row[c.key] = v;
    });
    if (rowHasData(row)) rows.push(row);
  }
  let grid = "";
  let page = "";
  for (let r = 0; r < headerIdx; r++) {
    for (const c of sheet.rows[r] ?? []) {
      const m = typeof c.v === "string" ? /^\s*(grid|page)\s*:\s*(.*)$/i.exec(c.v) : null;
      if (!m) continue;
      if ((m[1] ?? "").toLowerCase() === "grid") grid = (m[2] ?? "").trim();
      else page = (m[2] ?? "").trim();
    }
  }
  // A candidate column goes to the header when every sample that has it holds the same value.
  const header: EntryRow = {};
  const shared: string[] = [];
  for (const key of SHARED_CANDIDATES) {
    if (!settings.columns.some((c) => c.key === key)) continue;
    const values = new Set(rows.map((r) => r[key] ?? "").filter((v) => v !== ""));
    if (values.size > 1) continue;
    if (values.size === 0 && !DEFAULT_SHARED.includes(key)) continue;
    shared.push(key);
    const value = [...values][0];
    if (value !== undefined) header[key] = value;
    for (const row of rows) {
      const own = row[key];
      delete row[key];
      // a row holding nothing else keeps its value, so it is not dropped as an empty row
      if (own !== undefined && !rowHasData(row)) row[key] = own;
    }
  }
  return { header, shared, grid, page, rows: rows.length > 0 ? rows : blankRows(10) };
}

/** Move a column into the header (one value for all) or back onto the rows. */
export function shareColumn(sheet: EntrySheet, key: string): EntrySheet {
  if (sheet.shared.includes(key)) return sheet;
  const value = mostCommon(sheet.rows.map((r) => (r[key] ?? "").trim()));
  return {
    ...sheet,
    shared: [...sheet.shared, key],
    header: value === "" ? sheet.header : { ...sheet.header, [key]: value },
    rows: sheet.rows.map((r) => {
      const next = { ...r };
      delete next[key];
      return next;
    }),
  };
}
export function unshareColumn(sheet: EntrySheet, settings: Settings, key: string): EntrySheet {
  if (!sheet.shared.includes(key)) return sheet;
  const filled = new Map(effectiveRows(sheet, settings).map((r) => [r.index, r.row[key] ?? ""]));
  const header = { ...sheet.header };
  delete header[key];
  return {
    ...sheet,
    shared: sheet.shared.filter((k) => k !== key),
    header,
    rows: sheet.rows.map((r, i) => {
      const v = filled.get(i) ?? "";
      return v === "" ? r : { ...r, [key]: v };
    }),
  };
}
/** How many different values the rows hold for a column (to warn before sharing it). */
export const distinctValues = (sheet: EntrySheet, key: string): number =>
  new Set(sheet.rows.map((r) => (r[key] ?? "").trim()).filter((v) => v !== "")).size;

const SERIES_RE = /^(.*?)(\d+)(\D*)$/;
/** A value moved along its series: ("T-099", 1) -> "T-100". "" when it holds no number or would go below zero. */
function shiftSeries(value: string, by: number): string {
  const m = SERIES_RE.exec(value.trim());
  if (!m) return "";
  const digits = m[2] ?? "";
  const n = Number(digits) + by;
  if (n < 0) return "";
  return `${m[1] ?? ""}${String(n).padStart(digits.length, "0")}${m[3] ?? ""}`;
}
/** Next value in a series: 1006983 -> 1006984, "T-099" -> "T-100". */
export const nextInSeries = (value: string): string => shiftSeries(value, 1);

export type FillMode = "series" | "copy";
/** What dragging a cell down does by default: numbering columns count up, the others repeat the value. */
export const fillModeFor = (key: string): FillMode =>
  SERIES_KEYS.includes(key) || key === "SiteID" ? "series" : "copy";
const MAX_STEP = 100;
/**
 * How much a series grows per row: the difference from the cell above when both follow the same
 * pattern (532, 534 -> 2), else 1. A large jump (a new ticket book) is not taken as a step.
 */
export function seriesStep(rows: EntryRow[], key: string, from: number): number {
  const above = SERIES_RE.exec((rows[from - 1]?.[key] ?? "").trim());
  const own = SERIES_RE.exec((rows[from]?.[key] ?? "").trim());
  if (!above || !own || above[1] !== own[1] || above[3] !== own[3]) return 1;
  const step = Number(own[2]) - Number(above[2]);
  return step === 0 || Math.abs(step) > MAX_STEP ? 1 : step;
}
/** The values that filling `count` rows below row `from` would write, top to bottom. */
export function fillValues(
  rows: EntryRow[],
  key: string,
  from: number,
  count: number,
  mode: FillMode,
): string[] {
  const source = (rows[from]?.[key] ?? "").trim();
  const step = mode === "series" ? seriesStep(rows, key, from) : 0;
  return Array.from({ length: Math.max(0, count) }, (_, k) =>
    mode === "series" ? shiftSeries(source, step * (k + 1)) || source : source,
  );
}
/**
 * Fill a column from row `from` down to row `to` (both counted from 0), replacing what is there
 * and adding rows when the sheet is shorter. The SiteID follows a filled traverse or point.
 */
export function fillDown(
  rows: EntryRow[],
  key: string,
  from: number,
  to: number,
  mode: FillMode,
): EntryRow[] {
  const values = fillValues(rows, key, from, to - from, mode);
  const out = [...rows];
  while (out.length <= to) out.push({});
  values.forEach((value, k) => {
    const before = out[from + 1 + k] ?? {};
    const next = { ...before };
    if (value === "") delete next[key];
    else next[key] = value;
    out[from + 1 + k] = key === "Traverse_Num" || key === "Point" ? withSiteId(before, next) : next;
  });
  return out;
}
/** Fill the blank cells of a column below a typed value, counting up; only rows that hold other data. */
export function fillSeries(rows: EntryRow[], key: string): EntryRow[] {
  let last = "";
  return rows.map((r) => {
    const own = (r[key] ?? "").trim();
    if (own !== "") {
      last = own;
      return r;
    }
    if (last === "" || !rowHasData(r)) return r;
    const next = nextInSeries(last);
    if (next === "") return r;
    last = next;
    return { ...r, [key]: next };
  });
}

const siteId = (traverse: string, point: string): string =>
  traverse !== "" && /^\d+$/.test(point) ? `${traverse}-${point.padStart(3, "0")}` : "";
/**
 * The next sample after the last one typed: numbers count up, the SiteID follows the traverse and
 * point, and the description of the place is copied from the last ordinary sample; coordinates
 * and notes start empty.
 */
export function nextSample(rows: EntryRow[]): EntryRow {
  const filled = rows.filter(rowHasData);
  const last = filled[filled.length - 1];
  if (!last) return {};
  const template =
    [...filled].reverse().find((r) => !QAQC_TYPES.includes(norm(r["SampleType"]))) ?? last;
  const next: EntryRow = {};
  for (const [k, v] of Object.entries(template))
    if (!NOT_COPIED.includes(k) && !SERIES_KEYS.includes(k) && k !== "SiteID") next[k] = v;
  for (const key of SERIES_KEYS) {
    const source = [...filled].reverse().find((r) => (r[key] ?? "").trim() !== "");
    const v = source ? nextInSeries(source[key] ?? "") : "";
    if (v !== "") next[key] = v;
  }
  const site = siteId((next["Traverse_Num"] ?? "").trim(), (next["Point"] ?? "").trim());
  if (site !== "") next["SiteID"] = site;
  return next;
}
/** SiteID for a row whose traverse or point just changed, when it was blank or followed the old pair. */
export function withSiteId(before: EntryRow, after: EntryRow): EntryRow {
  const old = siteId((before["Traverse_Num"] ?? "").trim(), (before["Point"] ?? "").trim());
  const current = (after["SiteID"] ?? "").trim();
  const fresh = siteId((after["Traverse_Num"] ?? "").trim(), (after["Point"] ?? "").trim());
  if (fresh === "" || (current !== "" && current !== old)) return after;
  return { ...after, SiteID: fresh };
}

/** Paste a block copied from Excel (tabs and new lines) starting at a cell, adding rows as needed. */
export function pasteBlock(
  rows: EntryRow[],
  keys: string[],
  r0: number,
  c0: number,
  text: string,
): EntryRow[] {
  const lines = text
    .replace(/\r/g, "")
    .replace(/\n$/, "")
    .split("\n")
    .map((l) => l.split("\t"));
  const out = rows.map((r) => ({ ...r }));
  lines.forEach((cells, dr) => {
    while (out.length <= r0 + dr) out.push({});
    const target = out[r0 + dr];
    if (!target) return;
    cells.forEach((v, dc) => {
      const k = keys[c0 + dc];
      if (k === undefined) return;
      if (v.trim() === "") delete target[k];
      else target[k] = v.trim();
    });
  });
  return out;
}
