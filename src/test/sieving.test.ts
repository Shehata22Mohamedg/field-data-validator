import { describe, expect, it } from "vitest";
import {
  SIEVING_SETTINGS,
  validateSieving,
  parseSievingName,
  normalizeSievingSettings,
} from "@/lib/sieving/engine";
import { dateToSerial, type FileInput, type Cell } from "@/lib/validation/engine";
const date = dateToSerial(2026, 12, 22)!;
const cell = (v: string | number | null, isDate = false): Cell => ({ v, isDate });
function fixture(
  changes: Record<string, string | number | null> = {},
  name = "22122026_Sieving_Tracking_Sheet_PR3419_MK.xlsx",
): FileInput {
  const values: Record<string, string | number | null> = {
    Permit: 3419,
    SampleID: 1000001,
    Sample_Type: "SOF",
    Sieved_Status: "Yes",
    Technician: "Abdellahi",
    Field_Geologist: "MK",
    Sieving_Duration: 30,
    XRF_Weight: 50,
    Sample_Weight_g: 150,
    Date: date,
    ...changes,
  };
  return {
    fileName: name,
    sheets: [
      {
        name: SIEVING_SETTINGS.sheetName,
        rows: [
          ...Array.from({ length: 5 }, () => []),
          SIEVING_SETTINGS.columns.map((c) => cell(c.label)),
          SIEVING_SETTINGS.columns.map((c) =>
            cell(values[c.key] ?? null, c.key === "Date" && typeof values[c.key] === "number"),
          ),
        ],
      },
    ],
  };
}
const validate = (f: FileInput) => validateSieving([f], date)[0]!;
const messages = (f: FileInput) => validate(f).rows.flatMap((r) => r.issues.map((i) => i.message));
describe("Sieving rules from the supplied desktop script", () => {
  it("valid sheet receives full accuracy", () => {
    const r = validate(fixture());
    expect(r.errorCount).toBe(0);
    expect(r.warningCount).toBe(0);
    expect(r.accuracy).toBe(100);
    expect(r.cellsChecked).toBe(10);
  });
  it.each([
    [{ Permit: null }, "Permit is required for SOF"],
    [{ SampleID: "123" }, "SampleID “123” must be a 7-digit number"],
    [{ Sample_Type: "sof" }, "“sof” must be written exactly “SOF”"],
    [{ Sample_Type: "OTHER" }, "“OTHER” is not an allowed Sample Type (SOF, SOC, STD, BLK, DUP)"],
    [{ Sieved_Status: "yes" }, "Sieved Status “yes” must be “Yes” or “No”"],
    [{ Technician: "Other" }, "Responisble Technician “Other” is not in the technician list"],
    [{ Field_Geologist: "Other" }, "Field Geologist “Other” is not in the geologist list"],
    [{ Permit: 9999 }, "Permit 9999 is not in the permit list"],
    [{ Sieving_Duration: 121 }, "Sieving Duration 121 is outside the 5–120 range"],
    [{ XRF_Weight: 0 }, "XRF Weight must be greater than 0"],
    [{ Sample_Weight_g: 251 }, "Sample Weight 251 g is outside the 100–250 g range"],
    [{ Date: "22/12/2026" }, "Date must be a real Excel date (dd/mm/yyyy), not text"],
    [{ Date: date + 1 }, "Date 23/12/2026 is in the future"],
    [{ Technician: "Abdellahi " }, "Responisble Technician has leading or trailing spaces"],
  ] as [Record<string, string | number | null>, string][])("checks %j", (change, msg) => {
    expect(messages(fixture(change))).toContain(msg);
  });
  it("a warning costs 25% of one checked cell", () => {
    const r = validate(fixture({ Sieving_Duration: 121 }));
    expect(r.dataScore).toBe(97.5);
    expect(r.accuracy).toBe(98);
  });
  it("handles lookup overrides", () => {
    const f = fixture({ Technician: "Custom" });
    f.sheets.push({ name: "Look Up", rows: [[cell("Technician")], [cell("Custom")]] });
    expect(messages(f)).not.toContain(
      "Responisble Technician “Custom” is not in the technician list",
    );
  });
  it("accepts header aliases", () => {
    const f = fixture();
    f.sheets[0]!.rows[5]![4] = cell("Responsible Technician");
    expect(validate(f).errorCount).toBe(0);
  });
  it("warns on sample ID gaps and rejects duplicates", () => {
    const f = fixture();
    const next = fixture({ SampleID: 1000003 }).sheets[0]!.rows[6]!;
    f.sheets[0]!.rows.push(next, next);
    expect(messages(f)).toContain("SampleID jumps from 1000001 to 1000003; explain the gap");
    expect(messages(f)).toContain("SampleID 1000003 already used in row 8");
  });
  it("cross-file duplicates affect both occurrences", () => {
    const r = validateSieving(
      [fixture(), fixture({}, "22122026_Sieving_Tracking_Sheet_PR3419_MK-copy.xlsx")],
      date,
    );
    expect(r.every((s) => s.rows[0]!.issues.some((i) => i.rule === "Duplicates"))).toBe(true);
  });
  it("checks differing geologists and dates", () => {
    const f = fixture();
    f.sheets[0]!.rows.push(
      fixture({ Field_Geologist: "MV", Date: date - 1, SampleID: 1000002 }).sheets[0]!
        .rows[6]!,
    );
    expect(messages(f)).toContain(
      "Field Geologist “MV” differs from the rest of the sheet (“MK”)",
    );
    expect(messages(f)).toContain(
      "Date 21/12/2026 differs from the rest of the sheet (22/12/2026)",
    );
  });
  it("detects wrong header row and sheet name", () => {
    const f = fixture();
    f.sheets[0]!.name = "Wrong";
    f.sheets[0]!.rows.shift();
    expect(validate(f).fileIssues.map((i) => i.message)).toContain(
      "Column names are in row 5; they must be in row 6",
    );
  });
  it("rejects no-data workbooks", () => {
    const f = fixture();
    f.sheets[0]!.rows = [];
    expect(validate(f).fileIssues.map((i) => i.message)).toContain(
      "No sheet with the Permit and SampleID column names was found in this file",
    );
  });
  it("parses seven-digit filename dates", () => {
    expect(parseSievingName("2122026_Seiving Tracking Sheet_PR3419_MK.xlsx").date).toBe(
      dateToSerial(2026, 12, 2),
    );
  });
  it("standard file name separates the title with underscores, not spaces", () => {
    expect(validate(fixture()).fileIssues).toEqual([]);
    const spaced = validate(fixture({}, "22122026_Sieving Tracking Sheet_PR3419_MK.xlsx"));
    expect(spaced.fileIssues.map((i) => i.message)).toEqual([
      "“22122026_Sieving Tracking Sheet_PR3419_MK.xlsx” is close but not exact: use DDMMYYYY_Sieving_Tracking_Sheet_PR<permit>_<INITIALS>.xlsx (e.g. 06122026_Sieving_Tracking_Sheet_PR3829_SD.xlsx)",
    ]);
  });
  it("default columns are the fourteen sieving columns in order", () => {
    expect(SIEVING_SETTINGS.columns.map((c) => c.label)).toEqual([
      "Permit",
      "SampleID",
      "Sample Type",
      "Sieved Status (Yes/No)",
      "Responisble Technician",
      "Field Geologist",
      "Sieving Duration",
      "XRF Weight",
      "Sample Weight (g)",
      "Date",
      "Sample Location",
      "SOF Box Number",
      "XRF Box Number",
      "Comment",
    ]);
  });
  it("follows customized settings: title, limits, lists, required fields and check modes", () => {
    const custom = normalizeSievingSettings({
      fileName: { title: "Sieve Log" },
      limits: { durationMax: 200 },
      lists: { Technician: ["Custom"] },
      requirements: { Sample_Location: "RRRRR" },
      rules: { range: "off", codeList: "warning" },
    });
    expect(custom.limits.durationMin).toBe(5);
    const run = (f: FileInput) => validateSieving([f], date, custom)[0]!;
    const ok = run(
      fixture(
        { Technician: "Custom", Sieving_Duration: 150, Sample_Location: "Camp" },
        "22122026_Sieve Log_PR3419_MK.xlsx",
      ),
    );
    expect(ok.errorCount + ok.warningCount).toBe(0);
    const bad = run(fixture({ XRF_Weight: 500 }, "22122026_Sieve Log_PR3419_MK.xlsx"));
    expect(bad.rows[0]!.issues.map((i) => [i.severity, i.message])).toEqual([
      ["error", "Sample Location is required for SOF"],
      ["warning", "Responisble Technician “Abdellahi” is not in the technician list"],
    ]);
  });
  it("a settings file without a sieving part keeps the defaults", () => {
    expect(normalizeSievingSettings(null)).toBe(SIEVING_SETTINGS);
    expect(normalizeSievingSettings(JSON.parse(JSON.stringify(SIEVING_SETTINGS)))).toEqual(
      SIEVING_SETTINGS,
    );
  });
  it("geologists are listed by initials and the file name must carry the same initials", () => {
    expect(SIEVING_SETTINGS.headerRow).toBe(6);
    expect(SIEVING_SETTINGS.lists["Field_Geologist"]).toContain("JN");
    const geo = { Field_Geologist: "JN" };
    expect(
      validate(fixture(geo, "22122026_Sieving_Tracking_Sheet_PR3419_JN.xlsx")).errorCount,
    ).toBe(0);
    expect(
      validate(fixture(geo, "22122026_Sieving_Tracking_Sheet_PR3419_MK.xlsx")).fileIssues.map(
        (i) => i.message,
      ),
    ).toEqual(["File name says initials MK, the sheet says JN (initials JN)"]);
  });
  it("a list of full names still accepts all initials or first and last (JKN or JN)", () => {
    const named = normalizeSievingSettings({
      lists: { Field_Geologist: ["Jonathan KOMLA NYADZI"] },
    });
    const geo = { Field_Geologist: "Jonathan KOMLA NYADZI" };
    const run = (who: string) =>
      validateSieving(
        [fixture(geo, `22122026_Sieving_Tracking_Sheet_PR3419_${who}.xlsx`)],
        date,
        named,
      )[0]!;
    for (const who of ["JN", "JKN"]) expect(run(who).errorCount).toBe(0);
    expect(run("MK").fileIssues.map((i) => i.message)).toEqual([
      "File name says initials MK, the sheet says Jonathan KOMLA NYADZI (initials JKN)",
    ]);
  });
});
