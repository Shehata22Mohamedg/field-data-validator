// Pure sieving checks mirrored from scripts/sieving-validation.py.
import defaults from "./default-settings.json";
import {
  DEFAULT_SETTINGS as FIELD_SETTINGS,
  dateToSerial,
  formatSerial,
  todaySerial,
  columnLetter,
  totals,
  type FileInput,
  type Cell,
  type SheetResult,
  type RowResult,
  type Issue,
  type Severity,
  type CheckLine,
  type AccuracySettings,
  type ColumnDef,
  type RuleMode,
  type Settings,
} from "../validation/engine";
export interface SievingLimits {
  durationMin: number;
  durationMax: number;
  xrfWeightMin: number;
  xrfWeightMax: number;
  sampleWeightMin: number;
  sampleWeightMax: number;
  sampleIdDigits: number;
  dateSanityYears: number;
}
export interface SievingSettings {
  version: number;
  fileName: { title: string; permitPrefix: string };
  sheetName: string;
  lookupSheetName: string;
  headerRow: number;
  columns: ColumnDef[];
  /** other accepted spellings, by column header */
  aliases: Record<string, string[]>;
  lists: Record<string, string[]>;
  limits: SievingLimits;
  /** by column key: five letters for SOF, SOC, STD, BLK, DUP (R required, B blank, O optional) */
  requirements: Record<string, string>;
  qaqc: {
    enabled: boolean;
    cycle: number;
    blankPositions: number[];
    stdPositions: number[];
    fdupEvery: number;
  };
  accuracy: AccuracySettings;
  /** by rule id (a key of RULES) */
  rules: Record<string, RuleMode>;
}
export const SIEVING_SETTINGS = defaults as SievingSettings;
/** the sieving settings in the shape the shared scoring and screens read */
export const reportSettingsFor = (s: SievingSettings): Settings => ({
  ...FIELD_SETTINGS,
  accuracy: s.accuracy,
  columns: s.columns,
  rules: s.rules,
});
export const sievingFileStandard = (s: SievingSettings): string =>
  `DDMMYYYY_${s.fileName.title}_${s.fileName.permitPrefix}<permit>_<INITIALS>.xlsx`;
export const sievingFileExample = (s: SievingSettings): string =>
  `06122026_${s.fileName.title}_${s.fileName.permitPrefix}3829_SD.xlsx`;
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
/** Fill the sieving part of a loaded settings file with the defaults for anything missing or of the wrong type. */
export function normalizeSievingSettings(raw: unknown): SievingSettings {
  const d = SIEVING_SETTINGS;
  if (!isRecord(raw)) return d;
  const s = structuredClone(d);
  const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  const texts = (v: unknown[]) =>
    v.filter((x) => typeof x === "string" || typeof x === "number").map((x) => String(x));
  const name = raw["fileName"];
  if (isRecord(name)) {
    if (typeof name["title"] === "string" && name["title"].trim()) s.fileName.title = name["title"];
    if (typeof name["permitPrefix"] === "string") s.fileName.permitPrefix = name["permitPrefix"];
  }
  for (const key of ["sheetName", "lookupSheetName"] as const) {
    const v = raw[key];
    if (typeof v === "string" && v.trim()) s[key] = v;
  }
  if (num(raw["headerRow"])) s.headerRow = Math.max(1, Math.round(raw["headerRow"]));
  if (Array.isArray(raw["columns"])) {
    const cols: ColumnDef[] = [];
    for (const c of raw["columns"])
      if (
        isRecord(c) &&
        typeof c["key"] === "string" &&
        typeof c["label"] === "string" &&
        !cols.some((x) => x.key === c["key"])
      )
        cols.push({ key: c["key"], label: c["label"] });
    s.columns = [...cols, ...d.columns.filter((c) => !cols.some((x) => x.key === c.key))];
  }
  if (isRecord(raw["aliases"]))
    s.aliases = Object.fromEntries(
      Object.entries(raw["aliases"])
        .filter((e): e is [string, unknown[]] => Array.isArray(e[1]))
        .map(([k, v]) => [k, texts(v)]),
    );
  if (isRecord(raw["lists"]))
    for (const [k, v] of Object.entries(raw["lists"])) if (Array.isArray(v)) s.lists[k] = texts(v);
  if (isRecord(raw["limits"]))
    for (const k of Object.keys(s.limits) as (keyof SievingLimits)[]) {
      const v = raw["limits"][k];
      if (num(v)) s.limits[k] = v;
    }
  if (isRecord(raw["requirements"]))
    for (const [k, v] of Object.entries(raw["requirements"]))
      if (typeof v === "string" && /^[RBOC]{5}$/.test(v)) s.requirements[k] = v;
  const q = raw["qaqc"];
  if (isRecord(q)) {
    if (typeof q["enabled"] === "boolean") s.qaqc.enabled = q["enabled"];
    if (num(q["cycle"])) s.qaqc.cycle = Math.max(1, Math.round(q["cycle"]));
    if (num(q["fdupEvery"])) s.qaqc.fdupEvery = Math.max(0, Math.round(q["fdupEvery"]));
    for (const k of ["blankPositions", "stdPositions"] as const) {
      const v = q[k];
      if (Array.isArray(v)) s.qaqc[k] = v.filter(num);
    }
  }
  if (isRecord(raw["accuracy"]))
    for (const k of Object.keys(s.accuracy) as (keyof AccuracySettings)[]) {
      const v = raw["accuracy"][k];
      if (num(v)) s.accuracy[k] = Math.min(100, Math.max(0, v));
    }
  if (isRecord(raw["rules"]))
    for (const [k, v] of Object.entries(raw["rules"]))
      if (k in RULES && (v === "default" || v === "error" || v === "warning" || v === "off"))
        s.rules[k] = v;
  return s;
}
export const RULES = {
  fileName: "File name standard",
  sheetName: "Sheet name",
  headers: "Column headers",
  fileVsData: "File name vs data inside",
  required: "Required fields",
  format: "Format / data type",
  codeList: "Code lists",
  duplicates: "Duplicates",
  order: "Sequence order",
  range: "Range check",
  consistency: "Consistency",
  qaqc: "QAQC insertion positions",
};
const HEADLINE_RULES = [RULES.fileName, RULES.sheetName, RULES.headers, RULES.fileVsData];
const SETUP_RULES = HEADLINE_RULES;
const TYPES = ["SOF", "SOC", "STD", "BLK", "DUP"];
export { TYPES as SIEVING_TYPES };
const norm = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");
const display = (c: Cell) =>
  c.v === null ? "" : c.isDate && typeof c.v === "number" ? formatSerial(c.v) : String(c.v);
const blank = (c: Cell) => c.v === null || String(c.v).trim() === "";
const number = (c: Cell) =>
  typeof c.v === "number"
    ? c.v
    : typeof c.v === "string" && /^-?[0-9]+(\.[0-9]+)?$/.test(c.v.trim())
      ? Number(c.v)
      : null;
const fmt = (n: number) => String(Number(n.toFixed(2)));
const common = (vs: string[]) => {
  const counts = new Map<string, number>();
  let best = "",
    max = 0;
  for (const v of vs) {
    if (!v) continue;
    const n = (counts.get(v) ?? 0) + 1;
    counts.set(v, n);
    if (n > max) {
      best = v;
      max = n;
    }
  }
  return best;
};
const initials = (v: string) =>
  v
    .split(/[\s'_-]+/)
    .filter(Boolean)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
interface Parsed {
  standard: boolean;
  reason: string;
  date: number | null;
  permit: string;
  initials: string;
}
export function parseSievingName(file: string, S: SievingSettings = SIEVING_SETTINGS): Parsed {
  const esc = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const strict = new RegExp(
    `^(\\d{8})_${esc(S.fileName.title)}_${esc(S.fileName.permitPrefix)}(\\d+)_([A-Z]{2,4})\\.xlsx$`,
  ).exec(file);
  const lenient =
    /^(\d{7,8})[_\s-]+S(?:ei|ie)ving[_\s]+Tracking[_\s]+Sheet[_\s-]*(?:PR)?(\d+)[_\s-]+([a-z]{2,5})\.xlsx$/i.exec(
      file,
    );
  const m = strict ?? lenient;
  if (m) {
    const raw = m[1] ?? "";
    let date =
      raw.length === 8
        ? dateToSerial(Number(raw.slice(4)), Number(raw.slice(2, 4)), Number(raw.slice(0, 2)))
        : dateToSerial(Number(raw.slice(3)), Number(raw.slice(1, 3)), Number(raw[0]));
    let interp = "D-MM-YYYY";
    if (raw.length === 7 && date === null) {
      date = dateToSerial(Number(raw.slice(3)), Number(raw[2]), Number(raw.slice(0, 2)));
      interp = "DD-M-YYYY";
    }
    let reason = "";
    if (strict && date === null) reason = `“${file}” has an invalid date at the start (DDMMYYYY)`;
    else if (!strict) {
      reason = `“${file}” is close but not exact: use ${sievingFileStandard(S)} (e.g. ${sievingFileExample(S)})`;
      const note =
        raw.length === 7
          ? date !== null
            ? `7-digit date “${raw}” parsed as ${interp}`
            : `invalid 7-digit date “${raw}”`
          : date === null
            ? `invalid date “${raw}”`
            : "";
      if (note) reason = `“${file}”: ${note}; use standard format`;
    }
    return {
      standard: Boolean(strict && date !== null),
      reason,
      date,
      permit: m[2] ?? "",
      initials: (m[3] ?? "").toUpperCase(),
    };
  }
  const fallback = /^(\d*)[_\s-]*(.*?)[_\s-]*(?:PR)?(\d+)(?:[_\s-]+([a-z]{2,5}))?\.xlsx$/i.exec(
    file,
  );
  return {
    standard: false,
    reason: `“${file}” does not follow the standard: ${sievingFileStandard(S)}${fallback ? ` (e.g. ${sievingFileExample(S)})` : ""}`,
    date: null,
    permit: fallback?.[3] ?? "",
    initials: (fallback?.[4] ?? "").toUpperCase(),
  };
}
function empty(fileName: string, sheetName: string): SheetResult {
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
    cellsWithWarnings: 0,
    setupChecks: 0,
    setupLost: 0,
    setupScore: null,
    dataScore: null,
    accuracy: null,
    checks: [],
    fileIssues: [],
    rows: [],
  };
}
export interface SievingResult extends SheetResult {
  values: Record<string, string>[];
}
export function validateSieving(
  files: FileInput[],
  today = todaySerial(),
  S: SievingSettings = SIEVING_SETTINGS,
): SievingResult[] {
  const L = S.limits,
    report = reportSettingsFor(S);
  const results: SievingResult[] = [];
  const aliases: Record<string, string[]> = S.aliases;
  const requirements: Record<string, string> = S.requirements;
  const label = (key: string) => S.columns.find((c) => c.key === key)?.label ?? key;
  const make = (
    excelRow: number | null,
    column: string | null,
    severity: Severity,
    rule: string,
    message: string,
    value = "",
  ): Issue => ({ excelRow, column, severity, rule, message, value });
  for (const file of files) {
    const parsed = parseSievingName(file.fileName, S);
    const lists: Record<string, string[]> = structuredClone(S.lists);
    const lookup = file.sheets.find((s) => s.name === S.lookupSheetName);
    if (lookup) {
      let start = 0;
      for (const [i, r] of lookup.rows.slice(0, 20).entries()) {
        if (/tech/i.test(String(r[0]?.v ?? "")) || /geolog/i.test(String(r[2]?.v ?? ""))) {
          start = i + 1;
          break;
        }
      }
      for (const [key, col, ignored] of [
        ["Technician", 0, /^technicians?$/i],
        ["Field_Geologist", 2, /^geologists?$/i],
        ["Permit", 4, /^permit$/i],
        ["Sample_Type", 6, /^(sample type|sampletype)$/i],
      ] as const) {
        const vs = lookup.rows
          .slice(start)
          .map((r) => String(r[col]?.v ?? "").trim())
          .filter((v) => v && !ignored.test(v));
        if (vs.length) lists[key] = vs;
      }
    }
    let found = false;
    for (const sheet of file.sheets) {
      if (sheet.name === S.lookupSheetName) continue;
      const hi = sheet.rows.slice(0, 20).findIndex((r) => {
        const vs = r.map((c) => norm(String(c.v ?? "")));
        return vs.includes("PERMIT") && vs.includes("SAMPLEID");
      });
      if (hi < 0) continue;
      found = true;
      const result: SievingResult = { ...empty(file.fileName, sheet.name), values: [] };
      const fi = (severity: Severity, rule: string, message: string, value = "") => {
        const sev = applyMode(report, rule, severity);
        if (sev) result.fileIssues.push(make(null, null, sev, rule, message, value));
      };
      if (!parsed.standard) fi("error", RULES.fileName, parsed.reason, file.fileName);
      if (sheet.name !== S.sheetName)
        fi(
          "error",
          RULES.sheetName,
          `The sheet holding the data is named “${sheet.name}”; it must be named “${S.sheetName}”`,
          sheet.name,
        );
      if (hi + 1 !== S.headerRow)
        fi(
          "error",
          RULES.headers,
          `Column names are in row ${hi + 1}; they must be in row ${S.headerRow}`,
        );
      const raw = (sheet.rows[hi] ?? []).map(display),
        actual = raw.map((v) => v.trim());
      while (actual.at(-1) === "") actual.pop();
      const matches = (c: { label: string }, v: string) =>
        Boolean(v) && [c.label, ...(aliases[c.label] ?? [])].some((a) => norm(a) === norm(v));
      let positional = 0;
      S.columns.forEach((c, i) => {
        const v = actual[i] ?? "";
        if (!matches(c, v))
          fi(
            "error",
            RULES.headers,
            v
              ? `Column ${columnLetter(i + 1)}: found “${v}”, expected “${c.label}”`
              : `Column ${columnLetter(i + 1)}: “${c.label}” is missing`,
            v,
          );
        else {
          positional++;
          if (raw[i] !== v)
            fi(
              "error",
              RULES.headers,
              `Column ${columnLetter(i + 1)}: “${c.label}” has leading or trailing spaces`,
              raw[i] ?? "",
            );
        }
      });
      actual.slice(S.columns.length).forEach((v, i) => {
        if (v)
          fi(
            "error",
            RULES.headers,
            `Column ${columnLetter(S.columns.length + i + 1)}: unexpected extra column “${v}”`,
            v,
          );
      });
      const indices = new Map<string, number>(),
        used = new Set<number>();
      S.columns.forEach((c, i) => {
        if (positional >= Math.ceil(S.columns.length * 0.6)) {
          if (actual[i]) indices.set(c.key, i);
        } else {
          const j = actual.findIndex((v, k) => !used.has(k) && matches(c, v));
          if (j >= 0) {
            indices.set(c.key, j);
            used.add(j);
          }
        }
      });
      const rows = sheet.rows
        .slice(hi + 1)
        .map((raw, i) => {
          const get = (key: string): Cell =>
            raw[indices.get(key) ?? -1] ?? { v: null, isDate: false };
          const text = (key: string) => display(get(key)).trim();
          const type = TYPES.find((t) => t.toUpperCase() === text("Sample_Type").toUpperCase());
          const rr: RowResult = {
            excelRow: hi + i + 2,
            num: "",
            siteId: "",
            sampleId: text("SampleID"),
            sampleType: text("Sample_Type"),
            errors: 0,
            warnings: 0,
            issues: [],
            checked: S.columns
              .filter(
                (c) =>
                  indices.has(c.key) &&
                  (c.key === "Sample_Type" ||
                    !blank(get(c.key)) ||
                    (type && /[RC]/.test(requirements[c.key]?.[TYPES.indexOf(type)] ?? ""))),
              )
              .map((c) => c.label),
          };
          const add = (key: string, severity: Severity, rule: string, msg: string) => {
            const sev = applyMode(report, rule, severity);
            if (!sev) return;
            rr.issues.push(
              make(
                rr.excelRow,
                label(key),
                sev,
                rule,
                key && label(key) !== key ? msg.replaceAll(key, label(key)) : msg,
                display(get(key)),
              ),
            );
          };
          return { get, text, type, rr, add };
        })
        .filter(
          (r) =>
            !S.columns.every((c) => blank(r.get(c.key))) && norm(r.text("SampleID")) !== "SAMPLEID",
        );
      const mostPermit = common(rows.map((r) => r.text("Permit"))),
        mostGeo = common(rows.map((r) => r.text("Field_Geologist")));
      const dates = rows
        .map((r) => r.get("Date"))
        .filter((c) => c.isDate && typeof c.v === "number")
        .map((c) => Math.floor(Number(c.v)));
      const mostDate = common(dates.map(formatSerial));
      if (parsed.permit && mostPermit && parsed.permit !== mostPermit)
        fi(
          "error",
          RULES.fileVsData,
          `File name says permit ${parsed.permit}, the sheet says ${mostPermit}`,
          mostPermit,
        );
      // a name of three or more words may also be shortened to its first and last initials (JKN or JN)
      // a sheet that already holds the initials (MK) is compared as written
      const derived = /^[A-Z]{2,4}$/.test(mostGeo) ? mostGeo : initials(mostGeo);
      if (
        parsed.initials &&
        derived &&
        parsed.initials !== derived &&
        parsed.initials !== `${derived[0]}${derived.at(-1)}`
      )
        fi(
          "error",
          RULES.fileVsData,
          `File name says initials ${parsed.initials}, the sheet says ${mostGeo} (initials ${derived})`,
          mostGeo,
        );
      if (parsed.date !== null && mostDate && formatSerial(parsed.date) !== mostDate)
        fi(
          "error",
          RULES.fileVsData,
          `File name says ${formatSerial(parsed.date)}, the sheet says ${mostDate}`,
          mostDate,
        );
      result.permit = mostPermit;
      result.geologist = mostGeo;
      result.date = mostDate;
      let last: number | null = null;
      const seen = new Map<string, number>();
      for (const r of rows) {
        const { get, text, type, add, rr } = r;
        const tt = text("Sample_Type");
        if (indices.has("Sample_Type")) {
          if (!tt) add("Sample_Type", "error", RULES.required, "Sample Type is required");
          else if (!type)
            add(
              "Sample_Type",
              "error",
              RULES.codeList,
              `“${tt}” is not an allowed Sample Type (${TYPES.join(", ")})`,
            );
          else if (type !== tt)
            add(
              "Sample_Type",
              "error",
              RULES.codeList,
              `“${tt}” must be written exactly “${type}”`,
            );
        }
        if (type)
          for (const c of S.columns) {
            const req = requirements[c.key]?.[TYPES.indexOf(type)];
            if (!indices.has(c.key)) continue;
            if (blank(get(c.key)) && (req === "R" || req === "C"))
              add(c.key, "error", RULES.required, `${c.key} is required for ${type}`);
            if (!blank(get(c.key)) && req === "B")
              add(c.key, "error", RULES.required, `${c.key} must be blank for ${type}`);
          }
        for (const c of S.columns) {
          const v = get(c.key).v;
          if (c.key !== "Comment" && typeof v === "string" && v.trim() && v !== v.trim())
            add(c.key, "error", RULES.format, `${c.key} has leading or trailing spaces`);
        }
        const dec = (key: string) => {
          const c = get(key);
          if (blank(c)) return null;
          const n = number(c);
          if (n === null || c.isDate) {
            add(key, "error", RULES.format, `${key} must be a number`);
            return null;
          }
          return n;
        };
        const pc = get("Permit"),
          pn = number(pc);
        if (!blank(pc)) {
          if (pn === null || pc.isDate)
            add("Permit", "error", RULES.format, "Permit must be a whole number");
          else if (!Number.isInteger(pn) || pn <= 0)
            add("Permit", "error", RULES.format, "Permit must be a whole number greater than 0");
          else {
            if (!(lists["Permit"] ?? []).includes(String(pn)))
              add("Permit", "error", RULES.codeList, `Permit ${pn} is not in the permit list`);
            if (mostPermit && String(pn) !== mostPermit)
              add(
                "Permit",
                "error",
                RULES.consistency,
                `Permit ${pn} differs from the rest of the sheet (${mostPermit})`,
              );
          }
        }
        const st = text("SampleID");
        if (st) {
          if (!new RegExp(`^[0-9]{${L.sampleIdDigits}}$`).test(st))
            add(
              "SampleID",
              "error",
              RULES.format,
              `SampleID “${st}” must be a ${L.sampleIdDigits}-digit number`,
            );
          else {
            const n = Number(st),
              first = seen.get(st);
            if (first !== undefined)
              add(
                "SampleID",
                "error",
                RULES.duplicates,
                `SampleID ${st} already used in row ${first}`,
              );
            else seen.set(st, rr.excelRow);
            if (last !== null && n !== last + 1 && first === undefined)
              add(
                "SampleID",
                "warning",
                RULES.order,
                `SampleID jumps from ${last} to ${n}; explain the gap`,
              );
            last = n;
          }
        }
        const status = text("Sieved_Status"),
          tech = text("Technician"),
          geo = text("Field_Geologist");
        if (status && !(lists["Sieved_Status"] ?? []).includes(status))
          add(
            "Sieved_Status",
            "error",
            RULES.codeList,
            `Sieved Status “${status}” must be ${(lists["Sieved_Status"] ?? []).map((v) => `“${v}”`).join(" or ")}`,
          );
        if (tech && !(lists["Technician"] ?? []).includes(tech))
          add(
            "Technician",
            "error",
            RULES.codeList,
            `Technician “${tech}” is not in the technician list`,
          );
        if (geo && !(lists["Field_Geologist"] ?? []).includes(geo))
          add(
            "Field_Geologist",
            "error",
            RULES.codeList,
            `Field Geologist “${geo}” is not in the geologist list`,
          );
        const duration = dec("Sieving_Duration"),
          xrf = dec("XRF_Weight"),
          sw = dec("Sample_Weight_g");
        if (duration !== null && (duration < L.durationMin || duration > L.durationMax))
          add(
            "Sieving_Duration",
            "warning",
            RULES.range,
            `Sieving Duration ${fmt(duration)} is outside the ${L.durationMin}–${L.durationMax} range`,
          );
        if (xrf !== null) {
          if (xrf <= 0)
            add("XRF_Weight", "error", RULES.format, "XRF Weight must be greater than 0");
          else if (xrf < L.xrfWeightMin || xrf > L.xrfWeightMax)
            add(
              "XRF_Weight",
              "warning",
              RULES.range,
              `XRF Weight ${fmt(xrf)} is outside the ${L.xrfWeightMin}–${L.xrfWeightMax} range`,
            );
        }
        if (sw !== null) {
          if (sw <= 0)
            add(
              "Sample_Weight_g",
              "error",
              RULES.format,
              "Sample Weight (g) must be greater than 0",
            );
          else if (sw < L.sampleWeightMin || sw > L.sampleWeightMax)
            add(
              "Sample_Weight_g",
              "warning",
              RULES.range,
              `Sample Weight ${fmt(sw)} g is outside the ${L.sampleWeightMin}–${L.sampleWeightMax} g range`,
            );
        }
        const dc = get("Date");
        if (!blank(dc)) {
          if (!dc.isDate || typeof dc.v !== "number")
            add(
              "Date",
              "error",
              RULES.format,
              "Date must be a real Excel date (dd/mm/yyyy), not text",
            );
          else {
            const sd = Math.floor(dc.v),
              years = (today - sd) / 365.25;
            if (sd > today)
              add("Date", "error", RULES.range, `Date ${formatSerial(sd)} is in the future`);
            else if (years > L.dateSanityYears)
              add(
                "Date",
                "warning",
                RULES.range,
                `Date ${formatSerial(sd)} is ${years.toFixed(1)} years old (${L.dateSanityYears} year sanity limit) — check the year`,
              );
            if (mostDate && formatSerial(sd) !== mostDate)
              add(
                "Date",
                "error",
                RULES.consistency,
                `Date ${formatSerial(sd)} differs from the rest of the sheet (${mostDate})`,
              );
          }
        }
        if (mostGeo && geo && geo !== mostGeo)
          add(
            "Field_Geologist",
            "error",
            RULES.consistency,
            `Field Geologist “${geo}” differs from the rest of the sheet (“${mostGeo}”)`,
          );
        if (S.qaqc.enabled && /^[0-9]+$/.test(st) && type) {
          const n = Number(st),
            q = S.qaqc,
            pos = n % q.cycle;
          if (q.blankPositions.includes(pos) && type !== "BLK")
            add(
              "Sample_Type",
              "warning",
              RULES.qaqc,
              `SampleID ${n} is position ${pos}: a Blank is expected, found ${type}`,
            );
          if (q.stdPositions.includes(pos) && type !== "STD")
            add(
              "Sample_Type",
              "warning",
              RULES.qaqc,
              `SampleID ${n} is position ${pos}: a STD is expected, found ${type}`,
            );
          if (q.fdupEvery > 0 && n % q.fdupEvery === 0 && type !== "DUP")
            add(
              "Sample_Type",
              "warning",
              RULES.qaqc,
              `SampleID ${n} is a multiple of ${q.fdupEvery}: a DUP is expected, found ${type}`,
            );
        }
      }
      result.rows = rows.map((r) => r.rr);
      result.values = rows.map((r) =>
        Object.fromEntries(S.columns.map((c) => [c.label, r.text(c.key)])),
      );
      results.push(result);
    }
    if (!found) {
      const r: SievingResult = { ...empty(file.fileName, "—"), values: [] };
      if (!parsed.standard)
        r.fileIssues.push(make(null, null, "error", RULES.fileName, parsed.reason, file.fileName));
      r.fileIssues.push(
        make(
          null,
          null,
          "error",
          RULES.headers,
          "No sheet with the Permit and SampleID column names was found in this file",
        ),
        make(
          null,
          null,
          "error",
          RULES.sheetName,
          `No sheet holding data; the data sheet must be named “${S.sheetName}”`,
          file.sheets.map((s) => s.name).join(", "),
        ),
      );
      results.push(r);
    }
  }
  const occurrences = new Map<string, { result: SievingResult; row: RowResult }[]>();
  for (const result of results)
    for (const row of result.rows)
      if (new RegExp(`^[0-9]{${L.sampleIdDigits}}$`).test(row.sampleId)) {
        const a = occurrences.get(row.sampleId) ?? [];
        a.push({ result, row });
        occurrences.set(row.sampleId, a);
      }
  const duplicate = applyMode(report, RULES.duplicates, "error");
  for (const [id, places] of occurrences)
    for (const p of places) {
      const others = places
        .filter((o) => o.result !== p.result)
        .map((o) => `${o.result.fileName} / ${o.result.sheetName} / row ${o.row.excelRow}`);
      if (others.length && duplicate)
        p.row.issues.push(
          make(
            p.row.excelRow,
            label("SampleID"),
            duplicate,
            RULES.duplicates,
            `SampleID ${id} is also used in ${others.slice(0, 5).join(", ")}${others.length > 5 ? `, … (+${others.length - 5} more)` : ""}`,
            id,
          ),
        );
    }
  return results.map((r) => finalize(r, report, S.columns.length + 1) as SievingResult);
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function applyMode(settings: Settings, rule: string, severity: Severity): Severity | null {
  const mode =
    settings.rules[Object.entries(RULES).find(([, name]) => name === rule)?.[0] ?? ""] ?? "default";
  if (mode === "off") return null;
  return mode === "default" ? severity : mode;
}

function finalize(result: SheetResult, settings: Settings, headerUnits: number): SheetResult {
  let cellsChecked = 0;
  let errorCells = 0;
  let warningCells = 0;
  let errors = 0;
  let warnings = 0;
  let rowsWithErrors = 0;
  const groups = new Map<
    string,
    {
      errors: number;
      warnings: number;
      rows: Set<number>;
      columns: Map<string, number>;
      messages: string[];
    }
  >();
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
    // the worst issue of each cell decides what the cell costs
    const cells = new Map<string, Severity>();
    for (const issue of row.issues) {
      const g = group(issue.rule);
      if (issue.severity === "error") g.errors++;
      else g.warnings++;
      g.rows.add(row.excelRow);
      if (issue.column) g.columns.set(issue.column, (g.columns.get(issue.column) ?? 0) + 1);
      const key = issue.column ?? "";
      if (issue.severity === "error" || !cells.has(key)) cells.set(key, issue.severity);
    }
    const checked = new Set(row.checked);
    for (const [key, severity] of cells) {
      checked.add(key);
      if (severity === "error") errorCells++;
      else warningCells++;
    }
    cellsChecked += checked.size;
  }
  // file setup: one point per check that is switched on; column names lose a share of their point per wrong name
  const warningCost = settings.accuracy.warningWeightPct / 100;
  let setupChecks = 0;
  let setupLost = 0;
  for (const rule of SETUP_RULES) {
    if (applyMode(settings, rule, "error") === null) continue;
    setupChecks++;
    const g = groups.get(rule);
    if (!g) continue;
    setupLost +=
      rule === RULES.headers
        ? Math.min(1, (g.errors + warningCost * g.warnings) / headerUnits)
        : g.errors > 0
          ? 1
          : warningCost;
  }
  result.rowCount = result.rows.length;
  result.errorCount = errors;
  result.warningCount = warnings;
  result.rowsWithErrors = rowsWithErrors;
  result.cellsChecked = cellsChecked;
  result.cellsWithErrors = errorCells;
  result.cellsWithWarnings = warningCells;
  result.setupChecks = setupChecks;
  result.setupLost = setupLost;
  const pooled = totals([result], settings);
  Object.assign(result, {
    setupScore: pooled.setupScore,
    dataScore: pooled.dataScore,
    accuracy: pooled.accuracy,
  });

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
      text += ` (${cols
        .slice(0, 6)
        .map(([c, n]) => `${c} ${n}`)
        .join(", ")}${cols.length > 6 ? ", …" : ""})`;
    }
    if (g.messages.length > 0) {
      text += ` — ${g.messages.slice(0, 4).join("; ")}${g.messages.length > 4 ? `; +${g.messages.length - 4} more` : ""}`;
    }
    return { status, text };
  };
  for (const rule of HEADLINE_RULES) {
    // with no data rows there is nothing to compare, so do not report these as passed
    if (result.rows.length === 0 && !groups.has(rule) && rule === RULES.fileVsData) continue;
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
  if (!otherIssues && result.rows.length > 0)
    checks.push({ status: "pass", text: "All other sieving checks: OK" });
  if (result.rows.length === 0)
    checks.push({ status: "warn", text: "No data rows found under the column names" });
  result.checks = checks;
  return result;
}
