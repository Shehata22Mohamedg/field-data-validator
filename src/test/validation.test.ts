import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  EXPECTED_COLUMNS,
  RULES,
  normalizeSettings,
  byGeologist,
  dateToSerial,
  totals,
  validateFiles,
  type Cell,
  type ColumnName,
  type FileInput,
  type Settings,
} from "@/lib/validation/engine";

const DAY = dateToSerial(2026, 12, 10) ?? 0;
const GOOD_NAME = "10122026_Field_Data_Capture_Sheet_PR3419_MV.xlsx";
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
  return {
    result,
    errors: (rule: string) => all.filter((i) => i.rule === rule && i.severity === "error"),
  };
}

describe("field data validation", () => {
  it("accepts a clean sheet with 100% accuracy", () => {
    const { result } = run(file({}));
    expect(result.errorCount).toBe(0);
    expect(result.accuracy).toBe(100);
  });

  it("uses the requested default limits and file name title", () => {
    expect(DEFAULT_SETTINGS.fileName.title).toBe("Field_Data_Capture_Sheet");
    expect(DEFAULT_SETTINGS.limits.depthMin).toBe(10);
    expect(DEFAULT_SETTINGS.limits.weightMax).toBe(18);
    expect(
      run(file({ rows: [sofRow({ SampleDepth_cm: text(10), SampleWeight_kg: text(18) })] })).result
        .warningCount,
    ).toBe(0);
    expect(
      run(file({ rows: [sofRow({ SampleDepth_cm: text(9), SampleWeight_kg: text(19) })] })).result
        .warningCount,
    ).toBe(2);
  });

  it("flags a file name that is not the standard", () => {
    expect(
      run(file({ name: "10122026_Field Data Capture Sheet_PR3419_MV.xlsx" })).errors(
        RULES.fileName,
      ),
    ).toHaveLength(1);
    expect(
      run(file({ name: "32132026_Field_Data_Capture_Sheet_PR3419_MV.xlsx" })).errors(
        RULES.fileName,
      ),
    ).toHaveLength(1);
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
        rows: [
          sofRow({
            "Permit Num": text(3446),
            Geologist: text("DE"),
            SampleDate: { v: DAY - 1, isDate: true },
          }),
        ],
      }),
    );
    expect(
      errors(RULES.fileVsData)
        .map((i) => i.column)
        .sort(),
    ).toEqual(["Geologist", "Permit Num", "SampleDate"]);
  });

  it("requires the column names in row 6", () => {
    const { errors } = run(file({ headerRow: 7 }));
    expect(errors(RULES.headers)).toHaveLength(1);
    expect(errors(RULES.headers)[0]?.message).toContain("row 7");
  });

  describe("sheet header traverse ranges", () => {
    const cases: [string, string, boolean][] = [
      ...Array.from({ length: 7 }, (_, i): [string, string, boolean] =>
        ["REC_T012, to REC_T018", `REC_T${String(i + 12).padStart(3, "0")}`, true]),
      ["REC_T012, to REC_T018", "REC_T011", false],
      ["REC_T012, to REC_T018", "REC_T019", false],
      ["REC_T012, to REC_T018", "INFL_T014", false],
      ["REC_T012 to REC_T018", "REC_T014", true],
      ["REC_T012–REC_T018", "REC_T014", true],
      ["REC_T012-REC_T018", "REC_T014", true],
      ["REC_T018 TO REC_T012", "REC_T014", true],
      ["REC_T012; REC_T014 / REC_T018", "REC_T014", true],
      ["REC_T012, REC_T018", "REC_T014", false],
      ["REC_T012 to INFL_T018", "REC_T014", false],
      ["REC_T012 to REC_T018; REC_T030 to REC_T032", "REC_T031", true],
      ["", "REC_T014", true],
    ];
    const fixture = (line: string, traverse: string) => {
      const f = file({ rows: [sofRow({ Traverse_Num: text(traverse), SiteID: text(`${traverse}-532`) })] });
      const sheet = f.sheets[0];
      if (!sheet) throw new Error("no sheet");
      sheet.rows[4] = [text(`Line: ${line}`)];
      return f;
    };
    const messages = (f: FileInput) => run(f).result.fileIssues
      .filter((issue) => issue.rule === RULES.fileVsData).map((issue) => issue.message);

    it.each(cases)("checks header %s against %s (included: %s)", (line, traverse, included) => {
      expect(messages(fixture(line, traverse))).toEqual(included ? [] : [
        `Traverse ${traverse} is in the data but not in the sheet header line (“${line}”)`,
      ]);
    });


  });

  describe("permit borders", () => {
    const settings = () => {
      const s = normalizeSettings(JSON.parse(JSON.stringify(DEFAULT_SETTINGS)));
      s.permitBorders.polygons = { "3419": [[365000, 2530000], [365200, 2530000], [365200, 2531000], [365000, 2531000]] };
      return s;
    };
    const issues = (overrides: Partial<Record<ColumnName, Cell>>, s = settings()) =>
      run(file({ rows: [sofRow(overrides)] }), s).result.rows.flatMap((r) => r.issues).filter((i) => i.rule === RULES.permitBorders);

    it("accepts planned and actual positions inside the row's permit", () => {
      expect(issues({})).toEqual([]);
    });
    it("flags planned coordinates outside the permit independently", () => {
      expect(issues({ "PL-X_mE": text(364999) }).map((i) => [i.column, i.severity, i.message])).toEqual([
        ["PL-X_mE", "error", "Planned position (364999, 2530908) is outside permit PR3419 border (tolerance 0 m)"],
      ]);
    });
    it("flags actual coordinates outside the permit independently", () => {
      expect(issues({ X_mE: text(365201) }).map((i) => [i.column, i.severity])).toEqual([["X_mE", "error"]]);
    });
    it("flags both pairs when both are outside", () => {
      expect(issues({ "PL-X_mE": text(364999), X_mE: text(365201) }).map((i) => i.column)).toEqual(["PL-X_mE", "X_mE"]);
    });
    it("includes positions on edges and corners", () => {
      expect(issues({ "PL-X_mE": text(365000), "PL-Y_mN": text(2530000), X_mE: text(365200) })).toEqual([]);
    });
    it("uses the configurable metre tolerance", () => {
      const s = settings(); s.permitBorders.toleranceMeters = 1;
      expect(issues({ X_mE: text(365201) }, s)).toEqual([]);
      expect(issues({ X_mE: text(365201.1) }, s)).toHaveLength(1);
    });
    it("warns rather than claiming a pass when a permit has no polygon", () => {
      const s = settings(); s.permitBorders.polygons = {};
      expect(issues({}, s).map((i) => [i.column, i.severity])).toEqual([["Permit Num", "warning"]]);
    });
    it("does not compare coordinates in another datum/zone", () => {
      expect(issues({ Datum_Zone: text("28N"), X_mE: text(365201) }).map((i) => [i.column, i.severity])).toEqual([["Datum_Zone", "warning"]]);
    });
    it("does not treat missing coordinate pairs as outside", () => {
      expect(issues({ "PL-X_mE": text(null), X_mE: text(null) })).toEqual([]);
    });
    it("supports changing severity and switching the rule off", () => {
      const s = settings(); s.rules["permitBorders"] = "warning";
      expect(issues({ X_mE: text(365201) }, s)[0]?.severity).toBe("warning");
      s.rules["permitBorders"] = "off";
      expect(issues({ X_mE: text(365201) }, s)).toEqual([]);
    });
    it("lowers data accuracy for an outside position", () => {
      const good = run(file({}), settings()).result;
      const bad = run(file({ rows: [sofRow({ X_mE: text(365201), "PL-X_mE": text(365190) })] }), settings()).result;
      expect(bad.dataScore ?? 0).toBeLessThan(good.dataScore ?? 0);
      expect(bad.setupScore).toBe(good.setupScore);
    });
    it("keeps borders through settings export/import and supplies defaults for old files", () => {
      expect(normalizeSettings(JSON.parse(JSON.stringify(settings()))).permitBorders).toEqual(settings().permitBorders);
      expect(Object.keys(normalizeSettings({}).permitBorders.polygons)).toHaveLength(14);
    });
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
    const at = (dx: number) =>
      run(file({ rows: [sofRow({ X_mE: text(365080 + dx), Y_mN: text(2530908) })] }));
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
    expect(
      run(file({ rows: [std] }))
        .errors(RULES.mustBeBlank)
        .map((i) => i.column),
    ).toEqual([]);
    expect(
      run(file({ rows: [std.map((c, i) => (EXPECTED_COLUMNS[i] === "Target" ? text(null) : c))] }))
        .errors(RULES.required)
        .map((i) => i.message),
    ).toContain("Target is required for STD");
    expect(
      run(file({ rows: [std] }))
        .errors(RULES.required)
        .map((i) => i.column),
    ).toContain("Traverse_Num");
    expect(
      run(file({ rows: [sofRow({ SampleType: text("Blank"), Traverse_Num: text(null) })] }))
        .errors(RULES.required)
        .map((i) => i.column),
    ).toContain("Traverse_Num");
    expect(
      run(
        file({
          rows: [sofRow({ SampleType: text("Cancelled"), SampleDate: text(null) })],
        }),
      )
        .errors(RULES.required)
        .map((i) => i.column),
    ).toContain("SampleDate");
    const missing = run(file({ rows: [sofRow({ Lithology: text(null) })] }));
    expect(missing.errors(RULES.required).map((i) => i.column)).toEqual(["Lithology"]);
  });

  it("rejects codes that are not in the lists and SiteIDs that do not match", () => {
    const { errors } = run(
      file({
        rows: [
          sofRow({ Lithology: text("reg"), SoilType: text("ZZ"), SiteID: text("INFL_T030-999") }),
        ],
      }),
    );
    expect(errors(RULES.codeList).map((i) => i.column)).toEqual(["Lithology", "SoilType"]);
    expect(errors(RULES.consistency).map((i) => i.column)).toEqual(["SiteID"]);
  });

  it("rejects a SampleID used twice and a field duplicate that differs from its parent", () => {
    const dup = run(
      file({
        rows: [
          sofRow(),
          sofRow({
            Num: text(2),
            Point: text(533),
            SiteID: text("INFL_T030-533"),
            "Field Sequence": text(841),
            GPS_Point: text(747),
          }),
        ],
      }),
    );
    expect(dup.errors(RULES.duplicates).map((i) => i.column)).toEqual(["SampleID"]);
    const fdup = run(
      file({
        rows: [
          sofRow({ SampleID: text(1006999) }),
          sofRow({ SampleType: text("Fdup"), SampleID: text(1007000), SoilColour: text("GRY") }),
        ],
      }),
    );
    expect(fdup.errors(RULES.fdup).map((i) => i.column)).toEqual(["SoilColour"]);
  });

  it("requires Num, counting up one by one", () => {
    const second = {
      Point: text(533),
      SiteID: text("INFL_T030-533"),
      "Field Sequence": text(841),
      GPS_Point: text(747),
      SampleID: text(1006984),
    };
    const rows = (num: number | null) =>
      file({ rows: [sofRow(), sofRow({ ...second, Num: text(num) })] });
    expect(run(rows(2)).result.errorCount + run(rows(2)).result.warningCount).toBe(0);
    expect(
      run(rows(null))
        .errors(RULES.required)
        .map((i) => i.column),
    ).toEqual(["Num"]);
    expect(
      run(rows(1))
        .errors(RULES.duplicates)
        .map((i) => i.column),
    ).toEqual(["Num"]);
    expect(run(rows(5)).result.warningCount).toBe(1);
  });

  it("flags column names with spaces around them and elevations outside the range", () => {
    const spaced = [...EXPECTED_COLUMNS] as string[];
    spaced[1] = "Programme ";
    expect(run(file({ header: spaced })).errors(RULES.headers)).toHaveLength(1);
    expect(run(file({ rows: [sofRow({ Z_m: text(25450) })] })).result.warningCount).toBe(1);
  });

  it("can raise every check", () => {
    const station = (k: number, overrides: Partial<Record<ColumnName, Cell>> = {}): Cell[] =>
      sofRow({
        Num: text(k + 1),
        GPS_Point: text(746 + k),
        "Field Sequence": text(840 + k),
        Point: text(532 + k),
        SiteID: text(`INFL_T030-${532 + k}`),
        SampleID: text(1006983 + k),
        "PL-X_mE": text(365080 + 50 * k + (k === 4 ? 70 : 0)),
        X_mE: text(365084 + 50 * k + (k === 4 ? 70 : 0)),
        ...overrides,
      });
    const header = [...EXPECTED_COLUMNS] as string[];
    header[2] = "Campain";
    const { result } = run(
      file({
        name: "10122026_Field_Data_Capture_Sheet_PR3419_de.xlsx",
        sheet: "Feuil1",
        header,
        rows: [
          station(0),
          station(1, {
            "Permit Num": text(3446),
            X_mE: text(365300),
            Lithology: text(null),
            SampleDepth_cm: text(9),
            Alteration: text("ZZ"),
            SoilType: text("CS "),
          }),
          station(2, { SampleType: text("STD"), SampleID: text(1006990) }),
          station(3, {
            SampleID: text(1006983),
            "Field Sequence": text(800),
            Traverse_Num: text("INFL_T030"),
          }),
          station(4, { SiteID: text("INFL_T030-999"), "PL-X_mE": text(400000), X_mE: text(400004) }),
          sofRow({
            SampleType: text("Fdup"),
            SampleID: text(1007001),
            SoilColour: text("GRY"),
            Z_m: text("high"),
          }),
        ],
      }),
    );
    const raised = new Set(
      [...result.fileIssues, ...result.rows.flatMap((r) => r.issues)].map((i) => i.rule),
    );
    expect(Object.values(RULES).filter((rule) => !raised.has(rule))).toEqual([]);
  });

  describe("accuracy", () => {
    const second = {
      Num: text(2),
      Point: text(533),
      SiteID: text("INFL_T030-533"),
      "Field Sequence": text(841),
      GPS_Point: text(747),
      SampleID: text(1006984),
    };

    it("counts only cells that are filled in or required, so blank optional cells do not raise the score", () => {
      const std = sofRow({ SampleType: text("STD"), SampleID: text(1006985) }).map((cell, i) =>
        [
          "Programme",
          "Campaign",
          "Priority",
          "Target",
          "Permit Num",
          "Traverse_Num",
          "SampleID",
          "SampleType",
          "SampleDate",
          "Datum_Zone",
          "Geologist",
          "SiteDescription",
        ].includes(EXPECTED_COLUMNS[i] ?? "")
          ? cell
          : text(null),
      );
      const { result } = run(file({ rows: [std] }));
      expect(result.errorCount).toBe(0);
      expect(result.cellsChecked).toBe(12);
      // one wrong cell out of 33 filled cells
      const wrong = run(file({ rows: [sofRow({ Lithology: text("ZZZ") })] })).result;
      expect(wrong.cellsChecked).toBe(33);
      expect(wrong.dataScore).toBe(96.97);
      // a required cell left blank still counts, and counts as wrong
      const missing = run(file({ rows: [sofRow({ Lithology: text(null) })] })).result;
      expect(missing.cellsChecked).toBe(33);
      expect(missing.dataScore).toBe(96.97);
    });

    it("lowers the score for file setup problems: 20% of the accuracy by default", () => {
      const { result } = run(file({ sheet: "Feuil1" }));
      expect(result.dataScore).toBe(100);
      expect(result.setupScore).toBe(75);
      expect(result.accuracy).toBe(95);
      // one wrong column name out of 33 names + their row costs 1/34 of one of the four setup checks
      const header = [...EXPECTED_COLUMNS] as string[];
      header[2] = "Campain";
      expect(run(file({ header })).result.setupScore).toBe(99.26);
    });

    it("counts a warning as a quarter of an error by default", () => {
      const { result } = run(file({ rows: [sofRow({ SampleDepth_cm: text(9) })] }));
      expect(result.warningCount).toBe(1);
      expect(result.dataScore).toBe(99.24);
      expect(result.accuracy).toBe(99.39);
    });

    it("uses the weights from the settings", () => {
      const s = normalizeSettings(JSON.parse(JSON.stringify(DEFAULT_SETTINGS)));
      s.accuracy.setupWeightPct = 50;
      s.accuracy.warningWeightPct = 0;
      expect(run(file({ sheet: "Feuil1" }), s).result.accuracy).toBe(87.5);
      expect(run(file({ rows: [sofRow({ SampleDepth_cm: text(9) })] }), s).result.accuracy).toBe(
        100,
      );
    });

    it("pools the totals and groups them by geologist instead of averaging percentages", () => {
      // MV: 2 rows, 1 wrong cell of 66; DE: 1 row, 1 wrong cell of 33
      const mv = file({ rows: [sofRow({ Lithology: text("ZZZ") }), sofRow(second)] });
      const de = file({
        name: "10122026_Field_Data_Capture_Sheet_PR3419_DE.xlsx",
        rows: [sofRow({ Geologist: text("DE"), SampleID: text(1006990), Lithology: text("ZZZ") })],
      });
      const results = validateFiles([mv, de], DEFAULT_SETTINGS, DAY);
      expect(
        byGeologist(results, DEFAULT_SETTINGS).map((g) => [g.geologist, g.rows, g.dataScore]),
      ).toEqual([
        ["DE", 1, 96.97],
        ["MV", 2, 98.48],
      ]);
      // 2 wrong cells of 99, not the average of 96.97 and 98.48
      expect(totals(results, DEFAULT_SETTINGS).dataScore).toBe(97.98);
    });
  });

  describe("customized settings", () => {
    const custom = (change: (s: Settings) => void): Settings => {
      const s = normalizeSettings(JSON.parse(JSON.stringify(DEFAULT_SETTINGS)));
      change(s);
      return s;
    };
    const at = (dx: number) =>
      file({ rows: [sofRow({ X_mE: text(365080 + dx), Y_mN: text(2530908) })] });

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
      expect(
        run(file({}), s)
          .errors(RULES.codeList)
          .map((i) => i.column),
      ).toEqual(["Campaign", "Lithology"]);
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
      expect(
        run(file({ rows: [sofRow({ SampleDepth_cm: text(9) })] }), strict).errors(RULES.range),
      ).toHaveLength(1);
      expect(
        run(file({ rows: [sofRow({ SampleDepth_cm: text(9) })] })).errors(RULES.range),
      ).toHaveLength(0);
    });
  });
  it("standard defaults: Target is required for every sample type and JN is a geologist", () => {
    expect(DEFAULT_SETTINGS.requirements["Target"]).toBe("RRRRRR");
    expect(DEFAULT_SETTINGS.lists["Geologist"]).toContain("JN");
  });
});
