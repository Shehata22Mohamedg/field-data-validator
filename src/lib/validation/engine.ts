// Field data validation engine. Pure functions: no browser or Excel library here.
// The Python script (scripts/field_data_validation.py) mirrors these rules; change both together.
import defaults from "./default-settings.json";

export const EXPECTED_COLUMNS = [
  "Num",
  "Programme",
  "Campaign",
  "Priority",
  "Target",
  "GPS_Point",
  "Permit Num",
  "Traverse_Num",
  "Field Sequence",
  "Point",
  "SiteID",
  "SampleID",
  "SampleType",
  "SampleDate",
  "SampleDepth_cm",
  "SampleWeight_kg",
  "PL-X_mE",
  "PL-Y_mN",
  "X_mE",
  "Y_mN",
  "Z_m",
  "Datum_Zone",
  "Geologist",
  "Lithology",
  "Alteration",
  "Rego-Regime",
  "Rego-Type",
  "RegoThick_cm",
  "SoilColour",
  "SoilType",
  "Landform",
  "SlopeSteep",
  "SiteDescription",
] as const;
export type ColumnName = (typeof EXPECTED_COLUMNS)[number];

export type RuleMode = "default" | "error" | "warning" | "off";
export interface ColumnDef {
  /** what the column means to the checks; a built-in column name, or custom_N for an extra column */
  key: string;
  /** the header text expected in the sheet */
  label: string;
}
export interface Limits {
  maxDistance: number;
  warnDistance: number;
  depthMin: number;
  depthMax: number;
  weightMin: number;
  weightMax: number;
  thickMin: number;
  thickMax: number;
  thickStep: number;
  fdupWeightTolerancePct: number;
  sampleIdDigits: number;
  eastingDigits: number;
  northingDigits: number;
  spacingTolerance: number;
}
export interface Settings {
  version: number;
  fileName: { title: string; permitPrefix: string };
  sheetName: string;
  headerRow: number;
  columns: ColumnDef[];
  limits: Limits;
  qaqc: { cycle: number; blankPositions: number[]; stdPositions: number[]; fdupEvery: number };
  /** allowed values by column key; an empty list means the column is not checked against a list */
  lists: Record<string, string[]>;
  /** by column key: six letters for SOF, Fdup, STD, Blank, Cancelled, ABD (R required, B blank, O optional, C copy of parent) */
  requirements: Record<string, string>;
  /** by rule id (a key of RULES) */
  rules: Record<string, RuleMode>;
}
export const DEFAULT_SETTINGS = defaults as Settings;

export const RULES = {
  fileName: "File name standard",
  sheetName: "Sheet name",
  fileVsData: "File name vs data inside",
  headers: "Column headers",
  distance: "Planned vs actual distance",
  required: "Required fields",
  mustBeBlank: "Fields that must be blank",
  format: "Format / data type",
  codeList: "Code lists",
  consistency: "Consistency",
  duplicates: "Duplicates",
  order: "Sequence order",
  fdup: "Field duplicate vs parent",
  qaqc: "QAQC insertion positions",
  range: "Range check",
  gaps: "SampleID gaps",
  spaces: "Spaces / typing",
  spacing: "Planned point spacing",
} as const;
const HEADLINE_RULES: string[] = [
  RULES.fileName,
  RULES.sheetName,
  RULES.fileVsData,
  RULES.headers,
  RULES.distance,
];

export interface Cell {
  v: string | number | null;
  /** true when the Excel cell is a real date (v is then the Excel serial number) */
  isDate: boolean;
}
export interface SheetInput {
  name: string;
  /** rows[0] is Excel row 1 */
  rows: Cell[][];
}
export interface FileInput {
  fileName: string;
  sheets: SheetInput[];
}
export type Severity = "error" | "warning";
export interface Issue {
  excelRow: number | null;
  column: string | null;
  severity: Severity;
  rule: string;
  message: string;
  value: string;
}
export interface RowResult {
  excelRow: number;
  num: string;
  siteId: string;
  sampleId: string;
  sampleType: string;
  errors: number;
  warnings: number;
  issues: Issue[];
}
export interface CheckLine {
  status: "pass" | "fail" | "warn";
  text: string;
}
export interface SheetResult {
  fileName: string;
  sheetName: string;
  permit: string;
  geologist: string;
  date: string;
  line: string;
  rowCount: number;
  rowsWithErrors: number;
  errorCount: number;
  warningCount: number;
  cellsChecked: number;
  cellsWithErrors: number;
  /** 0-100, share of checked cells without an error; null when there is no data row */
  accuracy: number | null;
  checks: CheckLine[];
  fileIssues: Issue[];
  rows: RowResult[];
}

export const TYPES = ["SOF", "Fdup", "STD", "Blank", "Cancelled", "ABD"] as const;
type SampleType = (typeof TYPES)[number];
const RULE_ID = new Map<string, string>(Object.entries(RULES).map(([id, name]) => [name, id]));
const squeeze = (v: string): string => v.toUpperCase().replace(/\s+/g, "");
const escapeRe = (v: string): string => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function fileNameExample(settings: Settings): string {
  return `16122026_${settings.fileName.title}_${settings.fileName.permitPrefix}3796_DE.xlsx`;
}

/** Fill a loaded settings file with the defaults for anything missing or of the wrong type. */
export function normalizeSettings(raw: unknown): Settings {
  const d = DEFAULT_SETTINGS;
  if (!isRecord(raw)) return d;
  const str = (v: unknown, fallback: string): string => (typeof v === "string" && v.trim() !== "" ? v : fallback);
  const num = (v: unknown, fallback: number): number => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
  const nums = (v: unknown, fallback: number[]): number[] =>
    Array.isArray(v) ? v.filter((x): x is number => typeof x === "number" && Number.isFinite(x)) : fallback;
  const fileName = isRecord(raw["fileName"]) ? raw["fileName"] : {};
  const limitsIn = isRecord(raw["limits"]) ? raw["limits"] : {};
  const qaqc = isRecord(raw["qaqc"]) ? raw["qaqc"] : {};
  const limits = { ...d.limits };
  for (const key of Object.keys(limits) as (keyof Limits)[]) limits[key] = num(limitsIn[key], d.limits[key]);
  const columns: ColumnDef[] = [];
  if (Array.isArray(raw["columns"])) {
    for (const c of raw["columns"]) {
      if (isRecord(c) && typeof c["key"] === "string" && typeof c["label"] === "string" && !columns.some((x) => x.key === c["key"]))
        columns.push({ key: c["key"], label: c["label"] });
    }
  }
  for (const c of d.columns) if (!columns.some((x) => x.key === c.key)) columns.push(c);
  const lists: Record<string, string[]> = { ...d.lists };
  if (isRecord(raw["lists"])) {
    for (const [k, v] of Object.entries(raw["lists"]))
      if (Array.isArray(v)) lists[k] = v.filter((x) => typeof x === "string" || typeof x === "number").map((x) => String(x));
  }
  const requirements: Record<string, string> = { ...d.requirements };
  if (isRecord(raw["requirements"])) {
    for (const [k, v] of Object.entries(raw["requirements"]))
      if (typeof v === "string" && /^[RBOC]{6}$/.test(v)) requirements[k] = v;
  }
  const rules: Record<string, RuleMode> = { ...d.rules };
  if (isRecord(raw["rules"])) {
    for (const [k, v] of Object.entries(raw["rules"]))
      if (k in RULES && (v === "default" || v === "error" || v === "warning" || v === "off")) rules[k] = v;
  }
  return {
    version: 1,
    fileName: { title: str(fileName["title"], d.fileName.title), permitPrefix: typeof fileName["permitPrefix"] === "string" ? fileName["permitPrefix"] : d.fileName.permitPrefix },
    sheetName: str(raw["sheetName"], d.sheetName),
    headerRow: Math.max(1, Math.round(num(raw["headerRow"], d.headerRow))),
    columns,
    limits,
    qaqc: {
      cycle: Math.max(1, Math.round(num(qaqc["cycle"], d.qaqc.cycle))),
      blankPositions: nums(qaqc["blankPositions"], d.qaqc.blankPositions),
      stdPositions: nums(qaqc["stdPositions"], d.qaqc.stdPositions),
      fdupEvery: Math.max(0, Math.round(num(qaqc["fdupEvery"], d.qaqc.fdupEvery))),
    },
    lists,
    requirements,
    rules,
  };
}

const FDUP_SKIP: string[] = [
  "Num",
  "SampleID",
  "SampleType",
  "SampleWeight_kg",
  "SiteDescription",
];
const ALIASES: Record<string, string[]> = {
  Campaign: ["CAMPAIN"],
  "PL-X_mE": ["PLANNEDXME"],
  "PL-Y_mN": ["PLANNEDYMN"],
};

export const norm = (v: unknown): string =>
  String(v ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
const EMPTY: Cell = { v: null, isDate: false };
const isBlank = (c: Cell): boolean => c.v === null || String(c.v).trim() === "";
const pad2 = (n: number): string => String(n).padStart(2, "0");

export function dateToSerial(y: number, m: number, d: number): number | null {
  const t = Date.UTC(y, m - 1, d);
  const dt = new Date(t);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return Math.round(t / 86400000) + 25569;
}
export function formatSerial(serial: number): string {
  const dt = new Date((Math.floor(serial) - 25569) * 86400000);
  return `${pad2(dt.getUTCDate())}/${pad2(dt.getUTCMonth() + 1)}/${dt.getUTCFullYear()}`;
}
export function todaySerial(): number {
  const n = new Date();
  return dateToSerial(n.getFullYear(), n.getMonth() + 1, n.getDate()) ?? 0;
}
export function columnLetter(index: number): string {
  let n = index + 1;
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}
function display(c: Cell): string {
  if (c.v === null) return "";
  if (c.isDate && typeof c.v === "number") return formatSerial(c.v);
  return String(c.v);
}
function toNumber(c: Cell): number | null {
  if (typeof c.v === "number") return Number.isFinite(c.v) ? c.v : null;
  if (typeof c.v === "string" && /^-?\d+(\.\d+)?$/.test(c.v.trim())) return Number(c.v.trim());
  return null;
}
const fmtNum = (n: number): string => String(Math.round(n * 100) / 100);

export interface ParsedFileName {
  standard: boolean;
  reason: string;
  dateSerial: number | null;
  permit: string;
  geologist: string;
}
export function parseFileName(fileName: string, settings: Settings = DEFAULT_SETTINGS): ParsedFileName {
  const words = settings.fileName.title.trim().split(/\s+/).map(escapeRe);
  const prefix = escapeRe(settings.fileName.permitPrefix);
  const pattern = `DDMMYYYY_${settings.fileName.title}_${settings.fileName.permitPrefix}<permit>_<geologist>.xlsx`;
  const example = fileNameExample(settings);
  const strict = new RegExp(`^(\\d{2})(\\d{2})(\\d{4})_${words.join(" ")}_${prefix}(\\d+)_([A-Z]{2,4})\\.xlsx$`).exec(fileName);
  const m =
    strict ??
    new RegExp(`^(\\d{2})(\\d{2})(\\d{4})[_\\s-]+${words.join("[_\\s]+")}[_\\s-]+(?:${prefix})?(\\d+)[_\\s-]+([A-Za-z]+)\\.xlsx?$`, "i").exec(fileName);
  if (!m) {
    return {
      standard: false,
      reason: `“${fileName}” does not follow ${pattern} (e.g. ${example})`,
      dateSerial: null,
      permit: "",
      geologist: "",
    };
  }
  const dateSerial = dateToSerial(Number(m[3]), Number(m[2]), Number(m[1]));
  let reason = "";
  if (!strict) {
    reason = `“${fileName}” is close but not exact: use ${pattern} (e.g. ${example})`;
  } else if (dateSerial === null) {
    reason = `“${m[1]}${m[2]}${m[3]}” at the start of the file name is not a valid DDMMYYYY date`;
  }
  return {
    standard: reason === "",
    reason,
    dateSerial,
    permit: m[4] ?? "",
    geologist: (m[5] ?? "").toUpperCase(),
  };
}

export function findHeaderRow(sheet: SheetInput, maxRows = 20): number | null {
  for (let i = 0; i < Math.min(maxRows, sheet.rows.length); i++) {
    const vals = new Set((sheet.rows[i] ?? []).map((c) => norm(c.v)));
    if (vals.has("NUM") && vals.has("PROGRAMME")) return i;
  }
  return null;
}

interface SheetMeta {
  permit: string;
  geologist: string;
  dateSerial: number | null;
  line: string;
}
function readMeta(sheet: SheetInput, headerIdx: number): SheetMeta {
  const meta: SheetMeta = { permit: "", geologist: "", dateSerial: null, line: "" };
  for (let r = 0; r < headerIdx; r++) {
    const row = sheet.rows[r] ?? [];
    for (let c = 0; c < row.length; c++) {
      const cell = row[c] ?? EMPTY;
      if (typeof cell.v !== "string") continue;
      const m = /^\s*([A-Za-z ]+?)\s*:\s*(.*)$/.exec(cell.v);
      if (!m) continue;
      const label = norm(m[1]);
      let value = (m[2] ?? "").trim();
      let next: Cell = EMPTY;
      if (value === "") {
        next = row[c + 1] ?? EMPTY;
        if (!isBlank(next) && !String(next.v).includes(":")) value = display(next).trim();
      }
      if (value === "") continue;
      if (label === "PERMITNUM" || label === "PERMIT") meta.permit = value.replace(/\.0+$/, "");
      else if (label === "GEO" || label === "GEOLOGIST") meta.geologist = value.toUpperCase();
      else if (label === "LINE") meta.line = value;
      else if (label === "DATE") {
        if (next.isDate && typeof next.v === "number") meta.dateSerial = Math.floor(next.v);
        else {
          const d = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(value);
          if (d) meta.dateSerial = dateToSerial(Number(d[3]), Number(d[2]), Number(d[1]));
        }
      }
    }
  }
  return meta;
}

interface Draft {
  result: SheetResult;
  /** sampleId -> row results, for the cross-file duplicate check */
  sampleIds: Map<string, RowResult[]>;
}

function emptyResult(fileName: string, sheetName: string): SheetResult {
  return {
    fileName,
    sheetName,
    permit: "",
    geologist: "",
    date: "",
    line: "",
    rowCount: 0,
    rowsWithErrors: 0,
    errorCount: 0,
    warningCount: 0,
    cellsChecked: 0,
    cellsWithErrors: 0,
    accuracy: null,
    checks: [],
    fileIssues: [],
    rows: [],
  };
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

function validateSheet(
  fileName: string,
  parsed: ParsedFileName,
  sheet: SheetInput,
  headerIdx: number,
  today: number,
  settings: Settings,
): Draft {
  const result = emptyResult(fileName, sheet.name);
  const sampleIds = new Map<string, RowResult[]>();
  const columns = settings.columns;
  const keys = columns.map((c) => c.key);
  const labels = new Map(columns.map((c) => [c.key, c.label]));
  const labelOf = (key: string): string => labels.get(key) ?? key;
  const L = settings.limits;
  const fileIssue = (severity: Severity, rule: string, message: string, value = "") => {
    const sev = applyMode(settings, rule, severity);
    if (sev) result.fileIssues.push({ excelRow: null, column: null, severity: sev, rule, message, value });
  };

  // 1. file name standard
  if (!parsed.standard) fileIssue("error", RULES.fileName, parsed.reason, fileName);

  // 1b. sheet name
  if (sheet.name !== settings.sheetName) {
    fileIssue(
      "error",
      RULES.sheetName,
      `The sheet holding the data is named “${sheet.name}”; it must be named “${settings.sheetName}”`,
      sheet.name,
    );
  }

  // 3. header row and column names
  if (headerIdx + 1 !== settings.headerRow) {
    fileIssue(
      "error",
      RULES.headers,
      `Column names are in row ${headerIdx + 1}; they must be in row ${settings.headerRow}`,
    );
  }
  const headerCells = sheet.rows[headerIdx] ?? [];
  const actual = headerCells.map((c) => (c.v === null ? "" : String(c.v).trim()));
  while (actual.length > 0 && actual[actual.length - 1] === "") actual.pop();
  const matches = (col: ColumnDef, found: string): boolean =>
    found !== "" && (norm(found) === norm(col.label) || (ALIASES[col.key] ?? []).includes(norm(found)));
  let positional = 0;
  columns.forEach((col, i) => {
    const name = col.label;
    const found = actual[i] ?? "";
    if (found !== name) {
      fileIssue(
        "error",
        RULES.headers,
        found === ""
          ? `Column ${columnLetter(i)}: “${name}” is missing`
          : `Column ${columnLetter(i)}: found “${found}”, expected “${name}”`,
        found,
      );
    }
    if (matches(col, found)) positional++;
  });
  for (let i = columns.length; i < actual.length; i++) {
    const found = actual[i] ?? "";
    if (found !== "")
      fileIssue("error", RULES.headers, `Column ${columnLetter(i)}: unexpected extra column “${found}”`, found);
  }
  // map columns: by position when the layout is mostly right, otherwise by name
  const colIndex = new Map<string, number>();
  if (positional >= Math.ceil(columns.length * 0.6)) {
    columns.forEach((col, i) => {
      if ((actual[i] ?? "") !== "") colIndex.set(col.key, i);
    });
  } else {
    const used = new Set<number>();
    for (const col of columns) {
      const idx = actual.findIndex((found, i) => !used.has(i) && matches(col, found));
      if (idx >= 0) {
        used.add(idx);
        colIndex.set(col.key, idx);
      }
    }
  }

  // sheet metadata (the row above the column names: Permit Num, Date, Geo, Line)
  const meta = readMeta(sheet, headerIdx);
  result.permit = meta.permit;
  result.geologist = meta.geologist;
  result.date = meta.dateSerial === null ? "" : formatSerial(meta.dateSerial);
  result.line = meta.line;

  // 2. file name vs the sheet's own header line
  if (parsed.permit && meta.permit && parsed.permit !== meta.permit)
    fileIssue("error", RULES.fileVsData, `File name says permit ${parsed.permit}, the sheet header says ${meta.permit}`, meta.permit);
  if (parsed.geologist && meta.geologist && parsed.geologist !== meta.geologist)
    fileIssue("error", RULES.fileVsData, `File name says geologist ${parsed.geologist}, the sheet header says ${meta.geologist}`, meta.geologist);
  if (parsed.dateSerial !== null && meta.dateSerial !== null && parsed.dateSerial !== meta.dateSerial)
    fileIssue("error", RULES.fileVsData, `File name says ${formatSerial(parsed.dateSerial)}, the sheet header says ${formatSerial(meta.dateSerial)}`, formatSerial(meta.dateSerial));
  const refPermit = parsed.permit || meta.permit;
  const refGeo = parsed.geologist || meta.geologist;
  const refDate = parsed.dateSerial ?? meta.dateSerial;
  const refSource = parsed.permit || parsed.geologist || parsed.dateSerial !== null ? "file name" : "sheet header";

  // ---- data rows
  interface Row {
    res: RowResult;
    get: (c: string) => Cell;
    text: (c: string) => string;
    num: (c: string) => number | null;
    type: SampleType | null;
  }
  const rows: Row[] = [];
  for (let r = headerIdx + 1; r < sheet.rows.length; r++) {
    const raw = sheet.rows[r] ?? [];
    const get = (c: string): Cell => {
      const i = colIndex.get(c);
      return i === undefined ? EMPTY : (raw[i] ?? EMPTY);
    };
    if (!keys.some((c) => c !== "Num" && !isBlank(get(c)))) continue;
    const text = (c: string): string => display(get(c)).trim();
    const typeText = text("SampleType");
    const type = TYPES.find((t) => t.toUpperCase() === typeText.toUpperCase()) ?? null;
    rows.push({
      res: {
        excelRow: r + 1,
        num: text("Num"),
        siteId: text("SiteID"),
        sampleId: text("SampleID"),
        sampleType: typeText,
        errors: 0,
        warnings: 0,
        issues: [],
      },
      get,
      text,
      num: (c) => toNumber(get(c)),
      type,
    });
  }
  const add = (row: Row, column: string | null, severity: Severity, rule: string, message: string) => {
    const sev = applyMode(settings, rule, severity);
    if (!sev) return;
    const label = column === null ? null : labelOf(column);
    row.res.issues.push({
      excelRow: row.res.excelRow,
      column: label,
      severity: sev,
      rule,
      // messages are written with the built-in column name; show the header text the user chose
      message: column !== null && label !== null && label !== column ? message.split(column).join(label) : message,
      value: column ? display(row.get(column)) : "",
    });
  };
  const has = (c: string): boolean => colIndex.has(c);

  // parents for field duplicates: first non-Fdup row with the same SiteID
  const bySite = new Map<string, Row>();
  for (const row of rows) {
    const site = row.text("SiteID");
    if (row.type !== "Fdup" && site !== "" && !bySite.has(site)) bySite.set(site, row);
  }

  const lastSeq = new Map<string, number>();
  const lastDate = new Map<string, number>();
  const seenPoint = new Map<string, number>();
  const seenSite = new Map<string, number>();
  const seenSample = new Map<string, number>();
  const gpsSite = new Map<number, string>();
  let lastGps: number | null = null;
  let lastSampleId: number | null = null;

  rows.forEach((row, i) => {
    const { type } = row;
    const typeText = row.text("SampleType");
    const typeIdx = type === null ? -1 : TYPES.indexOf(type);

    // SampleType
    if (has("SampleType")) {
      if (typeText === "") add(row, "SampleType", "error", RULES.required, "SampleType is required");
      else if (type === null)
        add(row, "SampleType", "error", RULES.codeList, `“${typeText}” is not an allowed SampleType (${TYPES.join(", ")})`);
      else if (type !== typeText)
        add(row, "SampleType", "error", RULES.codeList, `“${typeText}” must be written exactly “${type}”`);
    }

    // required / must be blank, by SampleType
    if (typeIdx >= 0 && type !== null) {
      for (const col of keys) {
        const rule = settings.requirements[col]?.[typeIdx];
        if (!rule || !has(col)) continue;
        const blank = isBlank(row.get(col));
        if (blank && (rule === "R" || rule === "C"))
          add(row, col, "error", RULES.required, `${col} is required for ${type}`);
        if (!blank && rule === "B")
          add(row, col, "error", RULES.mustBeBlank, `${col} must be blank for ${type}`);
      }
    }

    // spaces
    for (const col of keys) {
      if (col === "SiteDescription") continue;
      const v = row.get(col).v;
      if (typeof v === "string" && v.trim() !== "" && v !== v.trim())
        add(row, col, "error", RULES.spaces, `${col} has leading or trailing spaces`);
    }

    // integers
    const intCol = (col: string): number | null => {
      const cell = row.get(col);
      if (isBlank(cell)) return null;
      const n = toNumber(cell);
      if (n === null || cell.isDate) {
        add(row, col, "error", RULES.format, `${col} must be a whole number`);
        return null;
      }
      if (!Number.isInteger(n) || n <= 0) {
        add(row, col, "error", RULES.format, `${col} must be a whole number greater than 0`);
        return null;
      }
      return n;
    };
    const decCol = (col: string): number | null => {
      const cell = row.get(col);
      if (isBlank(cell)) return null;
      const n = toNumber(cell);
      if (n === null || cell.isDate) {
        add(row, col, "error", RULES.format, `${col} must be a number`);
        return null;
      }
      return n;
    };

    const traverse = row.text("Traverse_Num");
    const campaign = row.text("Campaign");
    const gps = intCol("GPS_Point");
    const permit = intCol("Permit Num");
    const seq = intCol("Field Sequence");
    const point = intCol("Point");
    const depth = intCol("SampleDepth_cm");
    const thick = intCol("RegoThick_cm");
    const weight = decCol("SampleWeight_kg");
    const plx = decCol("PL-X_mE");
    const ply = decCol("PL-Y_mN");
    const x = decCol("X_mE");
    const y = decCol("Y_mN");
    decCol("Z_m");

    // Priority
    const priority = row.text("Priority");
    if (priority !== "" && (settings.lists["Priority"] ?? []).length === 0 && !/^Priority ?\d+$/.test(priority))
      add(row, "Priority", "error", RULES.format, `“${priority}” is not a valid priority (e.g. Priority 1)`);

    // Permit
    if (permit !== null) {
      if (refPermit && String(permit) !== refPermit)
        add(row, "Permit Num", "error", RULES.fileVsData, `Permit ${permit} differs from the ${refSource} (${refPermit})`);
    }

    // Traverse / Campaign
    if (traverse !== "") {
      const m = /^([A-Z0-9]+)_T\d{3}$/.exec(traverse);
      if (!m) add(row, "Traverse_Num", "error", RULES.format, `“${traverse}” must look like <CAMPAIGN>_T### (e.g. INFL_T011)`);
      else if (campaign !== "" && m[1] !== campaign)
        add(row, "Campaign", "error", RULES.consistency, `Campaign “${campaign}” does not match the Traverse_Num prefix “${m[1]}”`);
    }

    // order and uniqueness along the traverse
    if (type !== "Fdup" && traverse !== "") {
      if (seq !== null) {
        const prev = lastSeq.get(traverse);
        if (prev !== undefined && seq < prev)
          add(row, "Field Sequence", "error", RULES.order, `Field Sequence ${seq} goes backwards (previous on ${traverse} was ${prev})`);
        else if (prev !== undefined && seq === prev)
          add(row, "Field Sequence", "error", RULES.duplicates, `Field Sequence ${seq} is repeated on ${traverse}`);
        if (prev === undefined || seq > prev) lastSeq.set(traverse, seq);
      }
      if (point !== null) {
        const key = `${traverse}|${point}`;
        const first = seenPoint.get(key);
        if (first !== undefined)
          add(row, "Point", "error", RULES.duplicates, `Point ${point} on ${traverse} already used in row ${first}`);
        else seenPoint.set(key, row.res.excelRow);
      }
    }

    // SiteID
    const site = row.text("SiteID");
    if (site !== "" && traverse !== "" && point !== null) {
      const plain = `${traverse}-${point}`;
      const padded = `${traverse}-${String(point).padStart(3, "0")}`;
      if (site !== plain && site !== padded)
        add(row, "SiteID", "error", RULES.consistency, `SiteID “${site}” must equal Traverse_Num-Point (“${padded}”)`);
    }
    if (site !== "" && type !== "Fdup") {
      const first = seenSite.get(site);
      if (first !== undefined) add(row, "SiteID", "error", RULES.duplicates, `SiteID ${site} already used in row ${first}`);
      else seenSite.set(site, row.res.excelRow);
    }

    // GPS point
    if (gps !== null && type !== "Fdup") {
      const other = gpsSite.get(gps);
      if (other !== undefined && other !== site)
        add(row, "GPS_Point", "error", RULES.duplicates, `GPS_Point ${gps} is already used for site ${other}`);
      else gpsSite.set(gps, site);
      if (lastGps !== null && gps < lastGps)
        add(row, "GPS_Point", "warning", RULES.order, `GPS_Point ${gps} is lower than the previous one (${lastGps})`);
      lastGps = gps;
    }

    // SampleID
    const sampleText = row.text("SampleID");
    if (sampleText !== "") {
      if (!new RegExp(`^\\d{${L.sampleIdDigits}}$`).test(sampleText)) {
        add(row, "SampleID", "error", RULES.format, `SampleID “${sampleText}” must be a ${L.sampleIdDigits}-digit number`);
      } else {
        const n = Number(sampleText);
        const first = seenSample.get(sampleText);
        if (first !== undefined)
          add(row, "SampleID", "error", RULES.duplicates, `SampleID ${sampleText} already used in row ${first}`);
        else seenSample.set(sampleText, row.res.excelRow);
        const list = sampleIds.get(sampleText) ?? [];
        list.push(row.res);
        sampleIds.set(sampleText, list);
        if (lastSampleId !== null && n !== lastSampleId + 1 && first === undefined)
          add(row, "SampleID", "warning", RULES.gaps, `SampleID jumps from ${lastSampleId} to ${n}; explain the gap`);
        lastSampleId = n;
        // QAQC insertion positions inside each cycle of SampleIDs
        const q = settings.qaqc;
        const pos = n % q.cycle;
        const fdupDue = q.fdupEvery > 0 && n % q.fdupEvery === 0;
        if (type !== null) {
          if (q.blankPositions.includes(pos) && type !== "Blank")
            add(row, "SampleType", "warning", RULES.qaqc, `SampleID ${n} is position ${pos} of a ${q.cycle}-sample sequence: a Blank is expected, found ${type}`);
          if (q.stdPositions.includes(pos) && type !== "STD")
            add(row, "SampleType", "warning", RULES.qaqc, `SampleID ${n} is position ${pos} of a ${q.cycle}-sample sequence: a STD is expected, found ${type}`);
          if (fdupDue && type !== "Fdup")
            add(row, "SampleType", "warning", RULES.qaqc, `SampleID ${n} is a multiple of ${q.fdupEvery}: a Fdup is expected, found ${type}`);
          if (type === "STD" && q.stdPositions.length > 0 && !q.stdPositions.includes(pos))
            add(row, "SampleType", "warning", RULES.qaqc, `STD at SampleID ${n}: standards are expected at positions ${q.stdPositions.join(", ")} of each ${q.cycle}`);
          if (type === "Fdup" && q.fdupEvery > 0 && !fdupDue)
            add(row, "SampleType", "warning", RULES.qaqc, `Fdup at SampleID ${n}: field duplicates are expected at every multiple of ${q.fdupEvery}`);
        }
      }
    }

    // SampleDate
    const dateCell = row.get("SampleDate");
    let date: number | null = null;
    if (!isBlank(dateCell)) {
      if (!dateCell.isDate || typeof dateCell.v !== "number") {
        add(row, "SampleDate", "error", RULES.format, "SampleDate must be a real Excel date (dd/mm/yyyy), not text");
      } else {
        date = Math.floor(dateCell.v);
        if (date > today) add(row, "SampleDate", "error", RULES.range, `SampleDate ${formatSerial(date)} is in the future`);
        if (refDate !== null && date !== refDate)
          add(row, "SampleDate", "error", RULES.fileVsData, `SampleDate ${formatSerial(date)} differs from the ${refSource} (${formatSerial(refDate)})`);
        if (traverse !== "" && type !== "Fdup") {
          const prev = lastDate.get(traverse);
          if (prev !== undefined && date < prev)
            add(row, "SampleDate", "error", RULES.order, `SampleDate ${formatSerial(date)} is before the previous station on ${traverse} (${formatSerial(prev)})`);
          else if (date <= today) lastDate.set(traverse, date);
        }
      }
    }

    // Geologist
    const geo = row.text("Geologist");
    if (date !== null && geo === "" && has("Geologist") && !row.res.issues.some((x) => x.column === labelOf("Geologist")))
      add(row, "Geologist", "error", RULES.required, "Geologist is required when SampleDate is filled");
    if (geo !== "" && refGeo && geo.toUpperCase() !== refGeo)
      add(row, "Geologist", "error", RULES.fileVsData, `Geologist ${geo} differs from the ${refSource} (${refGeo})`);

    // code lists (dropdown lists); an empty list is not checked
    for (const col of keys) {
      const list = settings.lists[col];
      const v = row.text(col);
      if (col === "SampleType" || !list || list.length === 0 || v === "") continue;
      if (list.includes(v)) continue;
      const hit = list.find((code) => squeeze(code) === squeeze(v));
      add(
        row,
        col,
        "error",
        RULES.codeList,
        hit ? `${col} “${v}” must be written exactly “${hit}”` : `${col} “${v}” is not in the code list`,
      );
    }

    // ranges
    if (depth !== null && (depth < L.depthMin || depth > L.depthMax))
      add(row, "SampleDepth_cm", "warning", RULES.range, `SampleDepth_cm ${depth} is outside the ${L.depthMin}–${L.depthMax} cm protocol range`);
    if (weight !== null) {
      if (weight <= 0) add(row, "SampleWeight_kg", "error", RULES.format, "SampleWeight_kg must be greater than 0");
      else if (weight < L.weightMin) add(row, "SampleWeight_kg", "warning", RULES.range, `SampleWeight_kg ${fmtNum(weight)} is below the expected ${L.weightMin} kg`);
      else if (weight > L.weightMax) add(row, "SampleWeight_kg", "warning", RULES.range, `SampleWeight_kg ${fmtNum(weight)} looks too high; check the unit is kg, not g`);
    }
    if (thick !== null) {
      if (thick < L.thickMin || thick > L.thickMax) add(row, "RegoThick_cm", "warning", RULES.range, `RegoThick_cm ${thick} is outside the ${L.thickMin}–${L.thickMax} cm range`);
      else if (L.thickStep > 0 && thick % L.thickStep !== 0) add(row, "RegoThick_cm", "warning", RULES.range, `RegoThick_cm ${thick} is not a ${L.thickStep} cm step`);
    }

    // coordinates
    const digits = (n: number): number => String(Math.trunc(Math.abs(n))).length;
    const coord = (col: string, n: number | null, want: number) => {
      if (n !== null && digits(n) !== want)
        add(row, col, "error", RULES.format, `${col} must have ${want} digits before the decimal point (UTM metres)`);
    };
    const E = L.eastingDigits;
    const N = L.northingDigits;
    if (E !== N && x !== null && y !== null && digits(x) === N && digits(y) === E) {
      add(row, "X_mE", "error", RULES.format, "X_mE and Y_mN look swapped");
    } else {
      coord("X_mE", x, E);
      coord("Y_mN", y, N);
    }
    if (E !== N && plx !== null && ply !== null && digits(plx) === N && digits(ply) === E) {
      add(row, "PL-X_mE", "error", RULES.format, "PL-X_mE and PL-Y_mN look swapped");
    } else {
      coord("PL-X_mE", plx, E);
      coord("PL-Y_mN", ply, N);
    }
    // 4. planned vs actual
    if (plx !== null && ply !== null && x !== null && y !== null) {
      const d = Math.hypot(x - plx, y - ply);
      if (d >= L.maxDistance)
        add(row, "X_mE", "error", RULES.distance, `Actual position is ${fmtNum(d)} m from the planned point (must be less than ${L.maxDistance} m)`);
      else if (d > L.warnDistance)
        add(row, "X_mE", "warning", RULES.distance, `Actual position is ${fmtNum(d)} m from the planned point (investigate above ${L.warnDistance} m)`);
    }

    // Datum
    const datum = row.text("Datum_Zone");
    if (datum !== "" && (settings.lists["Datum_Zone"] ?? []).length === 0 && !/^\d{1,2}[NS]$/.test(datum))
      add(row, "Datum_Zone", "error", RULES.format, `Datum_Zone “${datum}” must look like 29N`);

    // field duplicate vs parent
    if (type === "Fdup") {
      const prevRow = rows[i - 1];
      const parent = (site !== "" ? bySite.get(site) : undefined) ?? (prevRow && prevRow.type === "SOF" ? prevRow : undefined);
      if (!parent) {
        add(row, "SampleType", "error", RULES.fdup, "No parent sample found for this field duplicate (same SiteID)");
      } else {
        for (const col of keys) {
          if (FDUP_SKIP.includes(col) || !has(col)) continue;
          const a = row.get(col);
          const b = parent.get(col);
          const na = toNumber(a);
          const nb = toNumber(b);
          const same = na !== null && nb !== null ? na === nb : display(a).trim() === display(b).trim();
          if (!same)
            add(row, col, "error", RULES.fdup, `${col} “${display(a)}” differs from the parent sample (“${display(b)}”, row ${parent.res.excelRow})`);
        }
        const pw = parent.num("SampleWeight_kg");
        if (weight !== null && pw !== null && pw > 0 && Math.abs(weight - pw) / pw > L.fdupWeightTolerancePct / 100)
          add(row, "SampleWeight_kg", "warning", RULES.fdup, `Weight ${fmtNum(weight)} kg is not close to the parent (${fmtNum(pw)} kg)`);
      }
    }
  });

  // batch consistency
  const programme = mostCommon(rows.map((r) => r.text("Programme")));
  const datumMode = mostCommon(rows.map((r) => r.text("Datum_Zone")));
  const byTraverse = new Map<string, Row[]>();
  for (const row of rows) {
    const p = row.text("Programme");
    if (p !== "" && p !== programme)
      add(row, "Programme", "error", RULES.consistency, `Programme “${p}” differs from the rest of the batch (“${programme}”)`);
    const d = row.text("Datum_Zone");
    if (d !== "" && d !== datumMode)
      add(row, "Datum_Zone", "error", RULES.consistency, `Datum_Zone “${d}” differs from the rest of the sheet (“${datumMode}”)`);
    const t = row.text("Traverse_Num");
    if (t !== "") byTraverse.set(t, [...(byTraverse.get(t) ?? []), row]);
  }
  const lineList = meta.line === "" ? [] : meta.line.split(/[/,;]+/).map((s) => s.trim()).filter((s) => s !== "");
  for (const [traverse, list] of byTraverse) {
    for (const col of ["Priority", "Permit Num"] as const) {
      const mode = mostCommon(list.map((r) => r.text(col)));
      for (const row of list) {
        const v = row.text(col);
        if (v !== "" && v !== mode)
          add(row, col, "error", RULES.consistency, `${col} “${v}” differs from the rest of traverse ${traverse} (“${mode}”)`);
      }
    }
    if (lineList.length > 0 && !lineList.includes(traverse))
      fileIssue("warning", RULES.fileVsData, `Traverse ${traverse} is in the data but not in the sheet header line (“${meta.line}”)`, traverse);
    // planned spacing
    const stations = list
      .filter((r) => r.type !== "Fdup")
      .map((r) => ({ r, p: r.num("Point"), px: r.num("PL-X_mE"), py: r.num("PL-Y_mN") }))
      .filter((s): s is { r: Row; p: number; px: number; py: number } => s.p !== null && s.px !== null && s.py !== null)
      .sort((a, b) => a.p - b.p);
    const steps: { r: Row; step: number }[] = [];
    for (let k = 1; k < stations.length; k++) {
      const a = stations[k - 1];
      const b = stations[k];
      if (!a || !b || b.p === a.p) continue;
      steps.push({ r: b.r, step: Math.hypot(b.px - a.px, b.py - a.py) / (b.p - a.p) });
    }
    const mode = Number(mostCommon(steps.map((s) => String(Math.round(s.step)))));
    if (steps.length >= 3 && Number.isFinite(mode)) {
      for (const s of steps) {
        if (Math.abs(s.step - mode) > L.spacingTolerance)
          add(s.r, "PL-X_mE", "warning", RULES.spacing, `Planned spacing to the previous point is ${fmtNum(s.step)} m per point; the rest of ${traverse} is ${mode} m`);
      }
    }
  }

  result.rows = rows.map((r) => r.res);
  if (!result.permit) result.permit = mostCommon(rows.map((r) => r.text("Permit Num")));
  if (!result.geologist) result.geologist = mostCommon(rows.map((r) => r.text("Geologist")));
  if (!result.date && parsed.dateSerial !== null) result.date = formatSerial(parsed.dateSerial);
  return { result, sampleIds };
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function applyMode(settings: Settings, rule: string, severity: Severity): Severity | null {
  const mode = settings.rules[RULE_ID.get(rule) ?? ""] ?? "default";
  if (mode === "off") return null;
  return mode === "default" ? severity : mode;
}

function finalize(result: SheetResult, settings: Settings): SheetResult {
  const errorCells = new Set<string>();
  let errors = 0;
  let warnings = 0;
  let rowsWithErrors = 0;
  const groups = new Map<string, { errors: number; warnings: number; rows: Set<number>; columns: Map<string, number>; messages: string[] }>();
  const group = (rule: string) => {
    let g = groups.get(rule);
    if (!g) {
      g = { errors: 0, warnings: 0, rows: new Set(), columns: new Map(), messages: [] };
      groups.set(rule, g);
    }
    return g;
  };
  for (const issue of result.fileIssues) {
    const g = group(issue.rule);
    if (issue.severity === "error") {
      g.errors++;
      errors++;
    } else {
      g.warnings++;
      warnings++;
    }
    g.messages.push(issue.message);
  }
  for (const row of result.rows) {
    row.errors = row.issues.filter((i) => i.severity === "error").length;
    row.warnings = row.issues.length - row.errors;
    errors += row.errors;
    warnings += row.warnings;
    if (row.errors > 0) rowsWithErrors++;
    for (const issue of row.issues) {
      const g = group(issue.rule);
      if (issue.severity === "error") {
        g.errors++;
        errorCells.add(`${row.excelRow}|${issue.column ?? ""}`);
      } else g.warnings++;
      g.rows.add(row.excelRow);
      if (issue.column) g.columns.set(issue.column, (g.columns.get(issue.column) ?? 0) + 1);
    }
  }
  result.rowCount = result.rows.length;
  result.errorCount = errors;
  result.warningCount = warnings;
  result.rowsWithErrors = rowsWithErrors;
  result.cellsChecked = result.rows.length * settings.columns.length;
  result.cellsWithErrors = errorCells.size;
  result.accuracy =
    result.cellsChecked === 0
      ? null
      : Math.round((1 - result.cellsWithErrors / result.cellsChecked) * 10000) / 100;

  const checks: CheckLine[] = [];
  const describe = (rule: string): CheckLine => {
    const g = groups.get(rule);
    if (!g) return { status: "pass", text: `${rule}: OK` };
    const status = g.errors > 0 ? "fail" : "warn";
    const parts: string[] = [];
    if (g.errors > 0) parts.push(plural(g.errors, "error"));
    if (g.warnings > 0) parts.push(plural(g.warnings, "warning"));
    let text = `${rule}: ${parts.join(", ")}`;
    if (g.rows.size > 0) text += ` in ${plural(g.rows.size, "row")}`;
    const cols = [...g.columns.entries()].sort((a, b) => b[1] - a[1]);
    if (cols.length > 0) {
      text += ` (${cols.slice(0, 6).map(([c, n]) => `${c} ${n}`).join(", ")}${cols.length > 6 ? ", …" : ""})`;
    }
    if (g.messages.length > 0) {
      text += ` — ${g.messages.slice(0, 4).join("; ")}${g.messages.length > 4 ? `; +${g.messages.length - 4} more` : ""}`;
    }
    return { status, text };
  };
  for (const rule of HEADLINE_RULES) {
    // with no data rows there is nothing to compare, so do not report these as passed
    if (result.rows.length === 0 && !groups.has(rule) && (rule === RULES.fileVsData || rule === RULES.distance)) continue;
    checks.push(describe(rule));
  }
  const others = Object.values(RULES).filter((r) => !HEADLINE_RULES.includes(r));
  let otherIssues = false;
  for (const rule of others) {
    if (groups.has(rule)) {
      checks.push(describe(rule));
      otherIssues = true;
    }
  }
  if (!otherIssues && result.rows.length > 0) checks.push({ status: "pass", text: "All other field checks: OK" });
  if (result.rows.length === 0) checks.push({ status: "warn", text: "No data rows found under the column names" });
  result.checks = checks;
  return result;
}

/** Validate a batch of workbooks. Returns one result per sheet that holds data (at least one per file). */
export function validateFiles(
  files: FileInput[],
  settings: Settings = DEFAULT_SETTINGS,
  today: number = todaySerial(),
): SheetResult[] {
  const drafts: Draft[] = [];
  const push = (list: Issue[], issue: Issue) => {
    const sev = applyMode(settings, issue.rule, issue.severity);
    if (sev) list.push({ ...issue, severity: sev });
  };
  for (const file of files) {
    const parsed = parseFileName(file.fileName, settings);
    let found = false;
    for (const sheet of file.sheets) {
      const headerIdx = findHeaderRow(sheet);
      if (headerIdx === null) continue;
      found = true;
      drafts.push(validateSheet(file.fileName, parsed, sheet, headerIdx, today, settings));
    }
    if (!found) {
      const result = emptyResult(file.fileName, "—");
      if (!parsed.standard)
        push(result.fileIssues, { excelRow: null, column: null, severity: "error", rule: RULES.fileName, message: parsed.reason, value: file.fileName });
      push(result.fileIssues, {
        excelRow: null,
        column: null,
        severity: "error",
        rule: RULES.headers,
        message: "No sheet with the Num and Programme column names was found in this file",
        value: "",
      });
      push(result.fileIssues, {
        excelRow: null,
        column: null,
        severity: "error",
        rule: RULES.sheetName,
        message: `No sheet holding data; the data sheet must be named “${settings.sheetName}”`,
        value: file.sheets.map((s) => s.name).join(", "),
      });
      drafts.push({ result, sampleIds: new Map() });
    }
  }
  // SampleID must be unique across the whole batch
  const seen = new Map<string, { draft: Draft; rows: RowResult[] }[]>();
  for (const draft of drafts) {
    for (const [id, rows] of draft.sampleIds) seen.set(id, [...(seen.get(id) ?? []), { draft, rows }]);
  }
  for (const [id, places] of seen) {
    if (places.length < 2) continue;
    for (const place of places) {
      const others = places
        .filter((p) => p !== place)
        .map((p) => `${p.draft.result.fileName} / ${p.draft.result.sheetName}`)
        .join(", ");
      for (const row of place.rows) {
        push(row.issues, {
          excelRow: row.excelRow,
          column: settings.columns.find((c) => c.key === "SampleID")?.label ?? "SampleID",
          severity: "error",
          rule: RULES.duplicates,
          message: `SampleID ${id} is also used in ${others}`,
          value: id,
        });
      }
    }
  }
  return drafts.map((d) => finalize(d.result, settings));
}

export interface Totals {
  files: number;
  sheets: number;
  rows: number;
  rowsWithErrors: number;
  errors: number;
  warnings: number;
  accuracy: number | null;
}
export function totals(results: SheetResult[]): Totals {
  const cells = results.reduce((s, r) => s + r.cellsChecked, 0);
  const bad = results.reduce((s, r) => s + r.cellsWithErrors, 0);
  return {
    files: new Set(results.map((r) => r.fileName)).size,
    sheets: results.length,
    rows: results.reduce((s, r) => s + r.rowCount, 0),
    rowsWithErrors: results.reduce((s, r) => s + r.rowsWithErrors, 0),
    errors: results.reduce((s, r) => s + r.errorCount, 0),
    warnings: results.reduce((s, r) => s + r.warningCount, 0),
    accuracy: cells === 0 ? null : Math.round((1 - bad / cells) * 10000) / 100,
  };
}
