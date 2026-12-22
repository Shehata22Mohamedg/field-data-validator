import { describe, expect, it } from "vitest";

import { DEFAULT_SETTINGS, validateFiles, dateToSerial } from "@/lib/validation/engine";
import {
  effectiveRows,
  fillDown,
  fillSeries,
  fromFileInput,
  newSheet,
  nextSample,
  pasteBlock,
  sheetFileName,
  shareColumn,
  toFileInput,
  unshareColumn,
  type EntryRow,
  type EntrySheet,
} from "@/lib/entry/sheet";

const S = DEFAULT_SETTINGS;
const TODAY = dateToSerial(2026, 12, 18) ?? 0;
const sof = (over: EntryRow = {}): EntryRow => ({
  Num: "1",
  Campaign: "INFL",
  Target: "Target 1",
  GPS_Point: "746",
  Traverse_Num: "INFL_T030",
  "Field Sequence": "840",
  Point: "532",
  SiteID: "INFL_T030-532",
  SampleID: "1006983",
  SampleType: "SOF",
  SampleDepth_cm: "30",
  SampleWeight_kg: "9",
  "PL-X_mE": "365080",
  "PL-Y_mN": "2530908",
  X_mE: "365084",
  Y_mN: "2530910",
  Z_m: "254.5",
  Lithology: "REG",
  Alteration: "CY",
  "Rego-Regime": "R",
  "Rego-Type": "NSOR",
  RegoThick_cm: "5",
  SoilColour: "BRN",
  SoilType: "CS",
  Landform: "FT",
  SlopeSteep: "FLT",
  SiteDescription: "Soil with quartz fragments",
  ...over,
});
function sheet(rows: EntryRow[], header: EntryRow = {}): EntrySheet {
  return {
    ...newSheet(S, new Date(2026, 11, 10)),
    header: {
      Programme: "Soil Sampling",
      Priority: "Priority1",
      "Permit Num": "3419",
      SampleDate: "10/12/2026",
      Datum_Zone: "29N",
      Geologist: "MV",
      ...header,
    },
    rows,
  };
}

describe("data entry sheet", () => {
  it("names the file by the standard from the header: date, permit and geologist", () => {
    expect(sheetFileName(sheet([sof()]), S)).toEqual({
      name: "10122026_Field_Data_Capture_Sheet_PR3419_MV.xlsx",
      complete: true,
      missing: [],
    });
    expect(sheetFileName(sheet([sof()], { Geologist: "" }), S).missing).toEqual(["geologist"]);
  });

  it("copies the header onto every sample, and a value typed in the row wins", () => {
    const rows = effectiveRows(sheet([sof(), {}, sof({ Geologist: "DE" })]), S);
    expect(rows.map((r) => r.index)).toEqual([0, 2]);
    expect(rows[0]?.row["Permit Num"]).toBe("3419");
    expect(rows[0]?.row["Geologist"]).toBe("MV");
    expect(rows[1]?.row["Geologist"]).toBe("DE");
  });

  it("does not copy a header value onto a sample type where that field must be blank", () => {
    const s = shareColumn(sheet([sof(), { SampleID: "1006985", SampleType: "STD" }]), "Target");
    expect(s.header["Target"]).toBe("Target 1");
    const blankOnStd = { ...S, requirements: { ...S.requirements, Target: "RRBBRR" } };
    const rows = effectiveRows(s, blankOnStd);
    expect(rows[0]?.row["Target"]).toBe("Target 1");
    expect(rows[1]?.row["Target"]).toBeUndefined();
    // the standard settings require Target on every sample type, so there it is copied
    expect(effectiveRows(s, S)[1]?.row["Target"]).toBe("Target 1");
    expect(rows[1]?.row["Permit Num"]).toBe("3419");
  });

  it("produces a sheet the validator accepts: file name, sheet name, column names and real dates", () => {
    const { file, rowIndex } = toFileInput(
      sheet([
        sof(),
        {},
        sof({
          Num: "2",
          GPS_Point: "747",
          "Field Sequence": "841",
          Point: "533",
          SiteID: "INFL_T030-533",
          SampleID: "1006984",
          "PL-X_mE": "365160",
          X_mE: "365164",
        }),
      ]),
      S,
    );
    expect(rowIndex).toEqual([0, 2]);
    expect(file.sheets[0]?.name).toBe("Field");
    const result = validateFiles([file], S, TODAY)[0];
    expect(result?.setupScore).toBe(100);
    expect(result?.rowCount).toBe(2);
    expect(result?.errorCount).toBe(0);
    expect(result?.permit).toBe("3419");
    expect(result?.geologist).toBe("MV");
  });

  it("reads an exported sheet back unchanged, with one-value columns in the header", () => {
    const original = sheet([
      sof(),
      sof({ Num: "2", Point: "533", SiteID: "INFL_T030-533", SampleID: "1006984" }),
    ]);
    const back = fromFileInput(toFileInput(original, S).file, S);
    expect(back?.header["Geologist"]).toBe("MV");
    expect(back?.header["SampleDate"]).toBe("10/12/2026");
    expect(back?.shared).toContain("Campaign");
    expect(back?.rows[0]?.["Geologist"]).toBeUndefined();
    expect(back && effectiveRows(back, S).map((r) => r.row)).toEqual(
      effectiveRows(original, S).map((r) => r.row),
    );
  });

  it("moves a column back onto the rows with its values", () => {
    const s = unshareColumn(sheet([sof(), {}]), S, "Geologist");
    expect(s.shared).not.toContain("Geologist");
    expect(s.rows[0]?.["Geologist"]).toBe("MV");
    expect(s.rows[1]).toEqual({});
  });

  it("starts the next sample from the last one: numbers count up, SiteID follows, coordinates and notes are empty", () => {
    const next = nextSample([sof(), { SampleID: "1006984", SampleType: "STD" }, {}]);
    expect(next).toMatchObject({
      Num: "2",
      GPS_Point: "747",
      "Field Sequence": "841",
      Point: "533",
      SiteID: "INFL_T030-533",
      SampleID: "1006985",
      SampleType: "SOF",
      Lithology: "REG",
    });
    expect(next["X_mE"]).toBeUndefined();
    expect(next["SiteDescription"]).toBeUndefined();
  });

  it("numbers blank cells as a series and pastes a block from Excel", () => {
    expect(
      fillSeries([{ SampleID: "1006999" }, { Num: "2" }, {}, { Num: "3" }], "SampleID").map(
        (r) => r["SampleID"],
      ),
    ).toEqual(["1006999", "1007000", undefined, "1007001"]);
    const pasted = pasteBlock([{}], ["Num", "SampleID"], 0, 0, "1\t100\r\n2\t101\n");
    expect(pasted).toEqual([
      { Num: "1", SampleID: "100" },
      { Num: "2", SampleID: "101" },
    ]);
  });

  it("fills down: numbering columns count up and the SiteID follows the point", () => {
    const rows: EntryRow[] = [
      { SampleID: "1006983", Traverse_Num: "INFL_T030", Point: "532", SiteID: "INFL_T030-532" },
      { Traverse_Num: "INFL_T030" },
      { Traverse_Num: "INFL_T030" },
    ];
    const ids = fillDown(rows, "SampleID", 0, 2, "series");
    expect(ids.map((r) => r["SampleID"])).toEqual(["1006983", "1006984", "1006985"]);
    const points = fillDown(rows, "Point", 0, 2, "series");
    expect(points.map((r) => r["Point"])).toEqual(["532", "533", "534"]);
    expect(points.map((r) => r["SiteID"])).toEqual([
      "INFL_T030-532",
      "INFL_T030-533",
      "INFL_T030-534",
    ]);
  });

  it("fills down: keeps the step of the two cells above and adds rows when the sheet is shorter", () => {
    const filled = fillDown([{ Point: "532" }, { Point: "534" }], "Point", 1, 4, "series");
    expect(filled.map((r) => r["Point"])).toEqual(["532", "534", "536", "538", "540"]);
  });

  it("fills down: repeating a value replaces what was typed below", () => {
    const filled = fillDown(
      [{ Lithology: "REG" }, { Lithology: "GRA", Num: "2" }, {}],
      "Lithology",
      0,
      2,
      "copy",
    );
    expect(filled).toEqual([
      { Lithology: "REG" },
      { Lithology: "REG", Num: "2" },
      { Lithology: "REG" },
    ]);
  });
});
