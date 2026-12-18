// Reads uploaded workbooks into the engine's plain input, and writes the Excel report.
// SheetJS is imported on demand so it stays out of the first page load.
import type { Cell, FileInput, SheetResult } from "./engine";
import { totals } from "./engine";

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

const bullets = (r: SheetResult): string =>
  r.checks.map((c) => `${c.status === "pass" ? "✔" : c.status === "warn" ? "!" : "✖"} ${c.text}`).join("\n");

export async function buildReport(results: SheetResult[]): Promise<Blob> {
  const XLSX = await import("xlsx");
  const t = totals(results);
  const summary: (string | number | null)[][] = [
    ["File name", "Sheet", "Permit", "Geologist", "Date", "Line", "Rows", "Rows with errors", "Errors", "Warnings", "Accuracy %", "Validations"],
    ...results.map((r) => [r.fileName, r.sheetName, r.permit, r.geologist, r.date, r.line, r.rowCount, r.rowsWithErrors, r.errorCount, r.warningCount, r.accuracy, bullets(r)]),
    ["ALL FILES", `${t.sheets} sheet(s)`, "", "", "", "", t.rows, t.rowsWithErrors, t.errors, t.warnings, t.accuracy, ""],
  ];
  const rowByRow: (string | number)[][] = [
    ["File name", "Sheet", "Excel row", "Num", "SiteID", "SampleID", "SampleType", "Status", "Errors", "Warnings", "Issues"],
  ];
  const issues: (string | number)[][] = [
    ["File name", "Sheet", "Excel row", "Column", "Severity", "Check", "Message", "Value"],
  ];
  for (const r of results) {
    for (const i of r.fileIssues) issues.push([r.fileName, r.sheetName, "", "", i.severity, i.rule, i.message, i.value]);
    for (const row of r.rows) {
      rowByRow.push([
        r.fileName,
        r.sheetName,
        row.excelRow,
        row.num,
        row.siteId,
        row.sampleId,
        row.sampleType,
        row.errors > 0 ? "Error" : row.warnings > 0 ? "Warning" : "OK",
        row.errors,
        row.warnings,
        row.issues.map((i) => `• ${i.message}`).join("\n"),
      ]);
      for (const i of row.issues)
        issues.push([r.fileName, r.sheetName, row.excelRow, i.column ?? "", i.severity, i.rule, i.message, i.value]);
    }
  }
  const wb = XLSX.utils.book_new();
  const add = (name: string, data: unknown[][], widths: number[]) => {
    const ws = XLSX.utils.aoa_to_sheet(data);
    ws["!cols"] = widths.map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(wb, ws, name);
  };
  add("Summary", summary, [46, 12, 10, 10, 12, 30, 8, 14, 8, 10, 11, 120]);
  add("Row by row", rowByRow, [46, 12, 10, 8, 18, 12, 12, 10, 8, 10, 120]);
  add("Issues", issues, [46, 12, 10, 18, 10, 30, 90, 24]);
  const out = XLSX.write(wb, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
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
