// Reads uploaded workbooks into the engine's plain input, and writes the Excel report.
// SheetJS is imported on demand so it stays out of the first page load.
import type { Cell, FileInput, Settings, SheetResult } from "./engine";
import { accuracyNote, byGeologist, rating, totals } from "./engine";

const MAX_COLUMNS = 80;

export async function readWorkbook(fileName: string, data: ArrayBuffer): Promise<FileInput> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(data, { cellNF: true, cellDates: false });
  const sheets = wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name];
    const rows: Cell[][] = [];
    const ref = ws?.["!ref"];
    if (!ws || !ref) return { name, rows };
    const range = XLSX.utils.decode_range(ref);
    const lastCol = Math.min(range.e.c, MAX_COLUMNS - 1);
    for (let r = 0; r <= range.e.r; r++) {
      const row: Cell[] = [];
      for (let c = 0; c <= lastCol; c++) {
        const cell = ws[XLSX.utils.encode_cell({ r, c })] as
          | { t: string; v?: unknown; z?: unknown; w?: string }
          | undefined;
        if (!cell || cell.v === undefined || cell.v === null || cell.t === "z") {
          row.push({ v: null, isDate: false });
        } else if (cell.t === "n" && typeof cell.v === "number") {
          const isDate = typeof cell.z === "string" || typeof cell.z === "number" ? XLSX.SSF.is_date(cell.z) : false;
          row.push({ v: cell.v, isDate });
        } else if (cell.t === "e") {
          row.push({ v: cell.w ?? "#ERROR", isDate: false });
        } else {
          row.push({ v: String(cell.v), isDate: false });
        }
      }
      rows.push(row);
    }
    return { name, rows };
  });
  return { fileName, sheets };
}

// Report palette: the same greens, cream and status colours as the app.
const C = {
  primary: "FF1F4A33",
  onPrimary: "FFFFFFFF",
  onPrimaryMuted: "FFC9D8CE",
  cream: "FFF8F5EE",
  band: "FFEDE8DC",
  border: "FFDAD4C5",
  text: "FF22302A",
  muted: "FF6B6F63",
  errBg: "FFF6D5D2",
  errFg: "FF9B1C1C",
  warnBg: "FFFBEFC9",
  warnFg: "FF7A5200",
  okBg: "FFD5EBDC",
  okFg: "FF1F6B3B",
};
const MARK = { pass: "✔", warn: "!", fail: "✖" } as const;
const MARK_COLOR = { pass: C.okFg, warn: C.warnFg, fail: C.errFg } as const;
const tone = (status: string): { bg: string; fg: string } | null =>
  status === "error" ? { bg: C.errBg, fg: C.errFg } : status === "warning" ? { bg: C.warnBg, fg: C.warnFg } : status === "ok" ? { bg: C.okBg, fg: C.okFg } : null;
const RATING_TONE = {
  good: { bg: C.okBg, fg: C.okFg },
  fair: { bg: C.warnBg, fg: C.warnFg },
  poor: { bg: C.errBg, fg: C.errFg },
} as const;
/** rows needed to show wrapped text in a column about `width` characters wide */
const lineCount = (text: string, width: number): number =>
  text.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(line.length / width)), 0);

export async function buildReport(results: SheetResult[], settings: Settings): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  type Worksheet = import("exceljs").Worksheet;
  type Row = import("exceljs").Row;
  const solid = (argb: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb } });
  const t = totals(results, settings);
  const accuracyTone = (a: number): { bg: string; fg: string } => RATING_TONE[rating(a, settings)];
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const wb = new ExcelJS.Workbook();

  const banner = (ws: Worksheet, title: string, subtitle: string, columns: number) => {
    for (const [r, text] of [[1, title], [2, subtitle]] as const) {
      const row = ws.getRow(r);
      for (let c = 1; c <= columns; c++) row.getCell(c).fill = solid(C.primary);
      const cell = row.getCell(1);
      cell.value = text;
      cell.font = r === 1 ? { bold: true, size: 18, color: { argb: C.onPrimary } } : { size: 10, color: { argb: C.onPrimaryMuted } };
      cell.alignment = { vertical: "middle", indent: 1 };
      row.height = r === 1 ? 34 : 20;
    }
  };
  const header = (ws: Worksheet, rowNumber: number, names: string[]) => {
    const row = ws.getRow(rowNumber);
    names.forEach((name, i) => {
      const cell = row.getCell(i + 1);
      cell.value = name.toUpperCase();
      cell.font = { bold: true, size: 9, color: { argb: C.muted } };
      cell.fill = solid(C.band);
      cell.alignment = { vertical: "middle", wrapText: true, indent: i === 0 ? 1 : 0 };
      cell.border = { bottom: { style: "medium", color: { argb: C.primary } } };
    });
    row.height = 24;
  };
  const body = (row: Row, columns: number, wrap: number, striped: boolean) => {
    for (let c = 1; c <= columns; c++) {
      const cell = row.getCell(c);
      cell.alignment = { vertical: "top", horizontal: "left", wrapText: c === wrap, indent: c === 1 ? 1 : 0 };
      cell.border = { bottom: { style: "thin", color: { argb: C.border } } };
      cell.font = { ...cell.font, color: cell.font?.color ?? { argb: C.text } };
      if (striped && !cell.fill) cell.fill = solid(C.cream);
    }
  };
  const pill = (row: Row, column: number, colors: { bg: string; fg: string } | null) => {
    if (!colors) return;
    const cell = row.getCell(column);
    cell.fill = solid(colors.bg);
    cell.font = { bold: true, color: { argb: colors.fg } };
  };
  /** a score cell: a percentage, coloured by its rating */
  const score = (row: Row, column: number, value: number | null, bold = false) => {
    const cell = row.getCell(column);
    cell.value = value === null ? "n/a" : value / 100;
    cell.numFmt = "0.00%";
    if (value === null) return;
    if (bold) pill(row, column, accuracyTone(value));
    else cell.font = { color: { argb: accuracyTone(value).fg } };
  };

  // ---- Summary
  const summary = wb.addWorksheet("Summary", { properties: { tabColor: { argb: C.primary } }, views: [{ showGridLines: false, state: "frozen", ySplit: 7 }] });
  const sWidths = [48, 12, 10, 11, 12, 30, 13, 13, 13, 12, 12, 12, 12, 120];
  summary.columns = sWidths.map((width) => ({ width }));
  banner(summary, "Field Data Validation Report", `Generated ${stamp}  ·  ${t.files} file(s)  ·  ${t.sheets} sheet(s)`, sWidths.length);
  const tiles: [string, string | number, { bg: string; fg: string } | null][] = [
    ["Files", t.files, null],
    ["Sheets", t.sheets, null],
    ["Rows", t.rows, null],
    ["Rows with errors", t.rowsWithErrors, t.rowsWithErrors > 0 ? tone("error") : null],
    ["Errors", t.errors, t.errors > 0 ? tone("error") : null],
    ["Warnings", t.warnings, t.warnings > 0 ? tone("warning") : null],
    ...([["File setup", t.setupScore], ["Data", t.dataScore], ["Overall accuracy", t.accuracy]] as const).map(
      ([label, value]): [string, string | number, { bg: string; fg: string } | null] => [
        label,
        value === null ? "n/a" : value / 100,
        value === null ? null : accuracyTone(value),
      ],
    ),
  ];
  tiles.forEach(([label, value, colors], i) => {
    const top = summary.getRow(4).getCell(i + 1);
    top.value = label.toUpperCase();
    top.font = { size: 8, bold: true, color: { argb: C.muted } };
    top.fill = solid(colors?.bg ?? C.cream);
    top.alignment = { indent: 1, vertical: "bottom", wrapText: true };
    const cell = summary.getRow(5).getCell(i + 1);
    cell.value = value;
    if (typeof value === "number" && i > 5) cell.numFmt = "0.00%";
    cell.font = { size: i < 6 ? 16 : 14, bold: true, color: { argb: colors?.fg ?? C.text } };
    cell.fill = solid(colors?.bg ?? C.cream);
    cell.alignment = { indent: 1, horizontal: "left", vertical: "middle" };
  });
  summary.getRow(4).height = 24;
  summary.getRow(5).height = 30;
  const note = summary.getRow(6).getCell(1);
  note.value = accuracyNote(settings);
  note.font = { size: 9, italic: true, color: { argb: C.muted } };
  note.alignment = { indent: 1, vertical: "middle" };
  summary.getRow(6).height = 20;
  header(summary, 7, ["File name", "Sheet", "Permit", "Geologist", "Date", "Line", "Rows", "Rows with errors", "Errors", "Warnings", "File setup", "Data", "Accuracy", "Validations"]);
  results.forEach((r, i) => {
    const row = summary.getRow(8 + i);
    row.values = [r.fileName, r.sheetName, r.permit, r.geologist, r.date, r.line, r.rowCount, r.rowsWithErrors, r.errorCount, r.warningCount];
    row.getCell(14).value = {
      richText: r.checks.flatMap((c, n) => [
        { font: { bold: true, color: { argb: MARK_COLOR[c.status] } }, text: `${MARK[c.status]}  ` },
        { font: { color: { argb: C.text } }, text: c.text + (n < r.checks.length - 1 ? "\n" : "") },
      ]),
    };
    row.getCell(1).font = { bold: true };
    if (r.errorCount > 0) row.getCell(9).font = { bold: true, color: { argb: C.errFg } };
    if (r.warningCount > 0) row.getCell(10).font = { bold: true, color: { argb: C.warnFg } };
    body(row, sWidths.length, 14, false);
    score(row, 11, r.setupScore);
    score(row, 12, r.dataScore);
    score(row, 13, r.accuracy, true);
    row.getCell(1).alignment = { vertical: "top", wrapText: true, indent: 1 };
    row.getCell(6).alignment = { vertical: "top", wrapText: true };
    row.height = Math.max(34, 15 * lineCount(r.checks.map((c) => c.text).join("\n"), 125) + 6);
  });

  // ---- By geologist
  const geoSheet = wb.addWorksheet("By geologist", { properties: { tabColor: { argb: C.okFg } }, views: [{ showGridLines: false, state: "frozen", ySplit: 3 }] });
  const gWidths = [18, 10, 10, 10, 16, 10, 12, 13, 13, 13];
  geoSheet.columns = gWidths.map((width) => ({ width }));
  const geologists = byGeologist(results, settings);
  banner(geoSheet, "By geologist", `${geologists.length} geologist(s)  ·  scores pooled over all their sheets`, gWidths.length);
  header(geoSheet, 3, ["Geologist", "Files", "Sheets", "Rows", "Rows with errors", "Errors", "Warnings", "File setup", "Data", "Accuracy"]);
  const geoNote = geoSheet.getRow(5 + geologists.length).getCell(1);
  geoNote.value = accuracyNote(settings);
  geoNote.font = { size: 9, italic: true, color: { argb: C.muted } };
  geologists.forEach((g, n) => {
    const row = geoSheet.getRow(4 + n);
    row.values = [g.geologist, g.files, g.sheets, g.rows, g.rowsWithErrors, g.errors, g.warnings];
    row.getCell(1).font = { bold: true };
    body(row, gWidths.length, 0, n % 2 === 1);
    score(row, 8, g.setupScore);
    score(row, 9, g.dataScore);
    score(row, 10, g.accuracy, true);
    row.height = 20;
  });

  // ---- Row by row and Issues
  const rowsSheet = wb.addWorksheet("Row by row", { properties: { tabColor: { argb: "FFB8860B" } }, views: [{ showGridLines: false, state: "frozen", ySplit: 3 }] });
  const rWidths = [48, 12, 10, 8, 18, 12, 12, 11, 8, 10, 120];
  rowsSheet.columns = rWidths.map((width) => ({ width }));
  banner(rowsSheet, "Row by row", `${t.rows} data row(s)  ·  ${t.rowsWithErrors} with errors`, rWidths.length);
  header(rowsSheet, 3, ["File name", "Sheet", "Excel row", "Num", "SiteID", "SampleID", "SampleType", "Status", "Errors", "Warnings", "Issues"]);
  const issuesSheet = wb.addWorksheet("Issues", { properties: { tabColor: { argb: C.errFg } }, views: [{ showGridLines: false, state: "frozen", ySplit: 3 }] });
  const iWidths = [48, 12, 10, 18, 11, 30, 90, 24];
  issuesSheet.columns = iWidths.map((width) => ({ width }));
  banner(issuesSheet, "Issues", `${t.errors} error(s)  ·  ${t.warnings} warning(s)`, iWidths.length);
  header(issuesSheet, 3, ["File name", "Sheet", "Excel row", "Column", "Severity", "Check", "Message", "Value"]);

  let rr = 4;
  let ir = 4;
  const addIssue = (r: SheetResult, excelRow: number | null, i: SheetResult["fileIssues"][number]) => {
    const row = issuesSheet.getRow(ir);
    row.values = [r.fileName, r.sheetName, excelRow, i.column ?? "", i.severity === "error" ? "Error" : "Warning", i.rule, i.message, i.value];
    pill(row, 5, tone(i.severity));
    body(row, iWidths.length, 7, ir % 2 === 1);
    row.height = Math.max(18, 15 * lineCount(i.message, 95) + 3);
    ir++;
  };
  for (const r of results) {
    for (const i of r.fileIssues) addIssue(r, null, i);
    for (const data of r.rows) {
      const status = data.errors > 0 ? "Error" : data.warnings > 0 ? "Warning" : "OK";
      const text = data.issues.map((i) => `• ${i.message}`).join("\n");
      const row = rowsSheet.getRow(rr);
      row.values = [r.fileName, r.sheetName, data.excelRow, data.num, data.siteId, data.sampleId, data.sampleType, status, data.errors, data.warnings, text];
      pill(row, 8, tone(status.toLowerCase()));
      body(row, rWidths.length, 11, rr % 2 === 1);
      row.height = Math.max(18, 15 * lineCount(text, 125) + 3);
      rr++;
      for (const i of data.issues) addIssue(r, data.excelRow, i);
    }
  }
  rowsSheet.autoFilter = { from: { row: 3, column: 1 }, to: { row: Math.max(3, rr - 1), column: rWidths.length } };
  issuesSheet.autoFilter = { from: { row: 3, column: 1 }, to: { row: Math.max(3, ir - 1), column: iWidths.length } };

  const out = await wb.xlsx.writeBuffer();
  return new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
