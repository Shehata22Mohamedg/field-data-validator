import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  EXPECTED_COLUMNS,
  RULES,
  normalizeSettings,
  dateToSerial,
  validateFiles,
  type Cell,
  type ColumnName,
  type FileInput,
  type Settings,
} from "@/lib/validation/engine";

const DAY = dateToSerial(2026, 12, 10) ?? 0;
const GOOD_NAME = "10122026_Field Data Capture Sheet_PR3419_MV.xlsx";
const text = (v: string | number | null): Cell => ({ v, isDate: false });

function sofRow(overrides: Partial<Record<ColumnName, Cell>> = {}): Cell[] {
  const base: Record<ColumnName, Cell> = {
    Num: text(1),
    Programme: text("Soil Sampling"),
    Campaign: text("INFL"),
    Priority: text("Priority1"),
    Target: text("Target 1"),
    GPS_Point: text(746),
    "Permit Num": text(3419),
    Traverse_Num: text("INFL_T030"),
    "Field Sequence": text(840),
    Point: text(532),
    SiteID: text("INFL_T030-532"),
    SampleID: text(1006983),
    SampleType: text("SOF"),
    SampleDate: { v: DAY, isDate: true },
    SampleDepth_cm: text(30),
    SampleWeight_kg: text(9),
    "PL-X_mE": text(365080),
    "PL-Y_mN": text(2530908),
    X_mE: text(365084),
    Y_mN: text(2530910),
    Z_m: text(254.5),
    Datum_Zone: text("29N"),
    Geologist: text("MV"),
    Lithology: text("REG"),
    Alteration: text("CY"),
    "Rego-Regime": text("R"),
    "Rego-Type": text("NSOR"),
    RegoThick_cm: text(5),
    SoilColour: text("BRN"),
    SoilType: text("CS"),
    Landform: text("FT"),
    SlopeSteep: text("FLT"),
    SiteDescription: text("Soil"),
    ...overrides,
  };
  return EXPECTED_COLUMNS.map((c) => base[c]);
}

function file(opts: {
  name?: string;
  sheet?: string;
  headerRow?: number;
  header?: string[];
  rows?: Cell[][];
}): FileInput {
  const headerRow = opts.headerRow ?? 6;
  const rows: Cell[][] = [];
  for (let i = 1; i < headerRow; i++) rows.push([]);
  rows.push((opts.header ?? [...EXPECTED_COLUMNS]).map((h) => text(h)));
  rows.push(...(opts.rows ?? [sofRow()]));
  return { fileName: opts.name ?? GOOD_NAME, sheets: [{ name: opts.sheet ?? "Field", rows }] };
}

function run(f: FileInput, settings: Settings = DEFAULT_SETTINGS) {
  const [result] = validateFiles([f], settings, DAY);
  if (!result) throw new Error("no result");
  const all = [...result.fileIssues, ...result.rows.flatMap((r) => r.issues)];
  return { result, errors: (rule: string) => all.filter((i) => i.rule === rule && i.severity === "error") };
}

describe("field data validation", () => {
  it("accepts a clean sheet with 100% accuracy", () => {
    const { result } = run(file({}));
    expect(result.errorCount).toBe(0);
    expect(result.accuracy).toBe(100);
  });

  it("flags a file name that is not the standard", () => {
    expect(run(file({ name: "10122026_Field_Data_Capture_Sheet_PR3419_MV.xlsx" })).errors(RULES.fileName)).toHaveLength(1);
    expect(run(file({ name: "32132026_Field Data Capture Sheet_PR3419_MV.xlsx" })).errors(RULES.fileName)).toHaveLength(1);
    expect(run(file({})).errors(RULES.fileName)).toHaveLength(0);
  });

  it('requires the data sheet to be named exactly "Field"', () => {
    expect(run(file({ sheet: "Feuil1" })).errors(RULES.sheetName)).toHaveLength(1);
    expect(run(file({ sheet: "Field Data" })).errors(RULES.sheetName)).toHaveLength(1);
    expect(run(file({ sheet: "Field" })).errors(RULES.sheetName)).toHaveLength(0);
  });

  it("compares permit, geologist and date in the file name with the data", () => {
    const { errors } = run(
      file({
        rows: [sofRow({ "Permit Num": text(3446), Geologist: text("DE"), SampleDate: { v: DAY - 1, isDate: true } })],
      }),
    );
    expect(errors(RULES.fileVsData).map((i) => i.column).sort()).toEqual(["Geologist", "Permit Num", "SampleDate"]);
  });

  it("requires the column names in row 6", () => {
    const { errors } = run(file({ headerRow: 7 }));
    expect(errors(RULES.headers)).toHaveLength(1);
    expect(errors(RULES.headers)[0]?.message).toContain("row 7");
  });

  it("requires the exact column names in the exact order", () => {
    const renamed = [...EXPECTED_COLUMNS] as string[];
    renamed[2] = "Campain";
    expect(run(file({ header: renamed })).errors(RULES.headers)).toHaveLength(1);
    const swapped = [...EXPECTED_COLUMNS] as string[];
    swapped[3] = "Target";
    swapped[4] = "Priority";
    expect(run(file({ header: swapped })).errors(RULES.headers)).toHaveLength(2);
  });

  it("requires the actual position to be less than 60 m from the planned point", () => {
    const at = (dx: number) => run(file({ rows: [sofRow({ X_mE: text(365080 + dx), Y_mN: text(2530908) })] }));
    expect(at(59.9).errors(RULES.distance)).toHaveLength(0);
    expect(at(60).errors(RULES.distance)).toHaveLength(1);
    expect(at(104).errors(RULES.distance)).toHaveLength(1);
  });

  it("applies required and blank fields by sample type", () => {
    const std = sofRow({
      SampleType: text("STD"),
      SampleID: text(1006985),
      Target: text("Target 1"),
      GPS_Point: text(null),
      Traverse_Num: text(null),
      "Field Sequence": text(null),
      Point: text(null),
      SiteID: text(null),
      SampleDepth_cm: text(null),
      SampleWeight_kg: text(null),
      "PL-X_mE": text(null),
      "PL-Y_mN": text(null),
      X_mE: text(null),
      Y_mN: text(null),
      Z_m: text(null),
      Lithology: text(null),
      Alteration: text(null),
      "Rego-Regime": text(null),
      "Rego-Type": text(null),
      RegoThick_cm: text(null),
      SoilColour: text(null),
      SoilType: text(null),
      Landform: text(null),
      SlopeSteep: text(null),
    });
    expect(run(file({ rows: [std] })).errors(RULES.mustBeBlank).map((i) => i.column)).toEqual(["Target"]);
    const missing = run(file({ rows: [sofRow({ Lithology: text(null) })] }));
    expect(missing.errors(RULES.required).map((i) => i.column)).toEqual(["Lithology"]);
  });

  it("rejects codes that are not in the lists and SiteIDs that do not match", () => {
    const { errors } = run(file({ rows: [sofRow({ Lithology: text("reg"), SoilType: text("ZZ"), SiteID: text("INFL_T030-999") })] }));
    expect(errors(RULES.codeList).map((i) => i.column)).toEqual(["Lithology", "SoilType"]);
    expect(errors(RULES.consistency).map((i) => i.column)).toEqual(["SiteID"]);
  });

  it("rejects a SampleID used twice and a field duplicate that differs from its parent", () => {
    const dup = run(file({ rows: [sofRow(), sofRow({ Point: text(533), SiteID: text("INFL_T030-533"), "Field Sequence": text(841), GPS_Point: text(747) })] }));
    expect(dup.errors(RULES.duplicates).map((i) => i.column)).toEqual(["SampleID"]);
    const fdup = run(file({ rows: [sofRow({ SampleID: text(1006999) }), sofRow({ SampleType: text("Fdup"), SampleID: text(1007000), SoilColour: text("GRY") })] }));
    expect(fdup.errors(RULES.fdup).map((i) => i.column)).toEqual(["SoilColour"]);
  });

  describe("customized settings", () => {
    const custom = (change: (s: Settings) => void): Settings => {
      const s = normalizeSettings(JSON.parse(JSON.stringify(DEFAULT_SETTINGS)));
      change(s);
      return s;
    };
    const at = (dx: number) => file({ rows: [sofRow({ X_mE: text(365080 + dx), Y_mN: text(2530908) })] });

    it("uses the distance limit from the settings", () => {
      const s = custom((x) => {
        x.limits.maxDistance = 30;
        x.limits.warnDistance = 10;
      });
      expect(run(at(35), s).errors(RULES.distance)).toHaveLength(1);
      expect(run(at(35)).errors(RULES.distance)).toHaveLength(0);
    });

    it("uses the sheet name, header row and file name title from the settings", () => {
      const s = custom((x) => {
        x.sheetName = "Data";
        x.headerRow = 3;
        x.fileName.title = "Soil Sheet";
        x.fileName.permitPrefix = "P";
      });
      const f = file({ name: "10122026_Soil Sheet_P3419_MV.xlsx", sheet: "Data", headerRow: 3 });
      expect(run(f, s).result.errorCount).toBe(0);
      expect(run(file({}), s).result.errorCount).toBeGreaterThan(0);
    });

    it("checks values against the dropdown lists in the settings", () => {
      const s = custom((x) => {
        x.lists["Lithology"] = ["XYZ"];
        x.lists["Campaign"] = ["REC"];
      });
      expect(run(file({}), s).errors(RULES.codeList).map((i) => i.column)).toEqual(["Campaign", "Lithology"]);
    });

    it("uses renamed headers and the required-field table from the settings", () => {
      const s = custom((x) => {
        const col = x.columns.find((c) => c.key === "Campaign");
        if (col) col.label = "Campain";
        x.requirements["Z_m"] = "RCBBBO";
      });
      const header = EXPECTED_COLUMNS.map((c) => (c === "Campaign" ? "Campain" : c));
      expect(run(file({ header }), s).result.errorCount).toBe(0);
      expect(run(file({}), s).errors(RULES.headers)).toHaveLength(1);
      const missing = run(file({ header, rows: [sofRow({ Z_m: text(null) })] }), s);
      expect(missing.errors(RULES.required).map((i) => i.column)).toEqual(["Z_m"]);
    });

    it("turns a check off or changes its severity", () => {
      const off = custom((x) => {
        x.rules["sheetName"] = "off";
      });
      expect(run(file({ sheet: "Feuil1" }), off).result.errorCount).toBe(0);
      const strict = custom((x) => {
        x.rules["range"] = "error";
      });
      expect(run(file({ rows: [sofRow({ SampleDepth_cm: text(15) })] }), strict).errors(RULES.range)).toHaveLength(1);
      expect(run(file({ rows: [sofRow({ SampleDepth_cm: text(15) })] })).errors(RULES.range)).toHaveLength(0);
    });
  });
});
