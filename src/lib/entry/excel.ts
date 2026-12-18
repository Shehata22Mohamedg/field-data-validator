// Writes the entry sheet as a Field Data Capture workbook: same sheet name, title rows, details
// line, column names and order the validator expects, with in-cell drop-downs from the settings.
import type { Settings } from "@/lib/validation/engine";
import { columnLetter } from "@/lib/validation/engine";
import { effectiveRows, metaLine, sectionOf, sheetTitle, toCell, type EntrySheet } from "./sheet";

const C = {
  primary: "FF1F4A33",
  onPrimary: "FFFFFFFF",
  cream: "FFF8F5EE",
  band: "FFEDE8DC",
  border: "FFDAD4C5",
  text: "FF22302A",
};
const BAND: Record<string, string> = {
  Sample: "FF1F4A33",
  Planned: "FF3F6C8C",
  Actual: "FF2F7F7A",
  Geology: "FF7A5C3E",
  Notes: "FF5A5F52",
  Other: "FF5A5F52",
};
/** blank ruled rows added under the samples, so the file also works as an empty form */
const SPARE_ROWS = 30;
const LIST_SHEET = "Lists";

export async function buildCaptureSheet(sheet: EntrySheet, settings: Settings): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  const solid = (argb: string) => ({
    type: "pattern" as const,
    pattern: "solid" as const,
    fgColor: { argb },
  });
  const thin = { style: "thin" as const, color: { argb: C.border } };
  const wb = new ExcelJS.Workbook();
  const head = settings.headerRow;
  const n = settings.columns.length;
  const ws = wb.addWorksheet(settings.sheetName, {
    views: [{ state: "frozen", ySplit: head, showGridLines: false }],
  });

  // Drop-down choices sit on a hidden sheet; cells point at them.
  const listWs = wb.addWorksheet(LIST_SHEET, { state: "veryHidden" });
  const ranges = new Map<string, string>();
  let listCol = 0;
  for (const c of settings.columns) {
    const values = settings.lists[c.key] ?? [];
    if (values.length === 0) continue;
    listCol++;
    values.forEach((v, r) => {
      listWs.getCell(r + 1, listCol).value = /^\d+$/.test(v) ? Number(v) : v;
    });
    const letter = columnLetter(listCol - 1);
    ranges.set(c.key, `${LIST_SHEET}!$${letter}$1:$${letter}$${values.length}`);
  }

  // Title and the details line above the column names.
  if (head >= 3) {
    const lastTitleRow = Math.max(1, head - 3);
    ws.mergeCells(1, 1, lastTitleRow, n);
    const title = ws.getCell(1, 1);
    title.value = sheetTitle(sheet, settings);
    title.font = { bold: true, size: 18, color: { argb: C.onPrimary } };
    title.fill = solid(C.primary);
    title.alignment = { vertical: "middle", horizontal: "center" };
    ws.getRow(1).height = 26;
  }
  if (head >= 2) {
    const metaRow = head - 1;
    const meta = metaLine(sheet, settings);
    meta.forEach((m, i) => {
      const end = (meta[i + 1]?.column ?? n) - 1;
      if (end > m.column) ws.mergeCells(metaRow, m.column + 1, metaRow, end + 1);
      const cell = ws.getCell(metaRow, m.column + 1);
      cell.value = m.text;
      cell.font = { bold: true, size: 10, color: { argb: C.text } };
      cell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    });
    for (let c = 1; c <= n; c++) {
      const cell = ws.getCell(metaRow, c);
      cell.fill = solid(C.band);
      cell.border = { top: thin, bottom: thin };
    }
    ws.getRow(metaRow).height = 22;
  }

  // Column names, exactly as the settings spell and order them.
  settings.columns.forEach((c, i) => {
    const cell = ws.getCell(head, i + 1);
    cell.value = c.label;
    cell.font = { bold: true, size: 10, color: { argb: C.onPrimary } };
    cell.fill = solid(BAND[sectionOf(c.key)] ?? C.primary);
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = { left: { style: "thin", color: { argb: C.onPrimary } } };
  });
  ws.getRow(head).height = 30;

  const samples = effectiveRows(sheet, settings);
  for (let i = 0; i < samples.length + SPARE_ROWS; i++) {
    const data = samples[i]?.row;
    const excelRow = head + 1 + i;
    settings.columns.forEach((c, k) => {
      const cell = ws.getCell(excelRow, k + 1);
      if (data) {
        const value = toCell(c.key, data[c.key] ?? "");
        if (value.isDate && typeof value.v === "number")
          cell.value = new Date((value.v - 25569) * 86400000);
        else if (value.v !== null) cell.value = value.v;
      }
      if (c.key === "SampleDate") cell.numFmt = "dd/mm/yyyy";
      cell.font = { size: 10, color: { argb: C.text } };
      if (i % 2 === 1) cell.fill = solid(C.cream);
      cell.border = { bottom: thin, right: thin };
      cell.alignment = {
        vertical: "middle",
        horizontal: c.key === "SiteDescription" ? "left" : "center",
      };
      const range = ranges.get(c.key);
      if (range)
        cell.dataValidation = {
          type: "list",
          allowBlank: true,
          showErrorMessage: false,
          formulae: [range],
        };
    });
  }

  settings.columns.forEach((c, k) => {
    const longest = Math.max(c.label.length, ...samples.map((s) => (s.row[c.key] ?? "").length));
    ws.getColumn(k + 1).width = Math.min(
      Math.max(longest + 3, 9),
      c.key === "SiteDescription" ? 70 : 24,
    );
  });

  const out = await wb.xlsx.writeBuffer();
  return new Blob([out], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}
