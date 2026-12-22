import { byGeologist, totals, accuracyNote } from "../validation/engine";
import {
  SIEVING_SETTINGS,
  reportSettingsFor,
  type SievingResult,
  type SievingSettings,
} from "./engine";
export async function buildSievingReport(
  results: SievingResult[],
  combined = false,
  settings: SievingSettings = SIEVING_SETTINGS,
): Promise<Blob> {
  const reportSettings = reportSettingsFor(settings);
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const sheet = (
    name: string,
    title: string,
    headers: string[],
    rows: (string | number | null)[][],
  ) => {
    const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 4 }] });
    ws.mergeCells(1, 1, 1, headers.length);
    ws.getCell(1, 1).value = title;
    ws.getRow(1).height = 34;
    ws.getCell(1, 1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F4A33" } };
    ws.getCell(1, 1).font = { bold: true, size: 18, color: { argb: "FFFFFFFF" } };
    ws.mergeCells(2, 1, 2, headers.length);
    ws.getCell(2, 1).value = accuracyNote(reportSettings);
    ws.getCell(2, 1).alignment = { wrapText: true };
    ws.getRow(2).height = 30;
    ws.getRow(4).values = headers;
    ws.getRow(4).font = { bold: true, color: { argb: "FF1F4A33" } };
    ws.getRow(4).eachCell((c) => {
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEDE8DC" } };
      c.alignment = { wrapText: true };
    });
    rows.forEach((values, i) => {
      const r = ws.addRow(values);
      r.eachCell((c) => {
        c.alignment = { vertical: "top", wrapText: true };
        if (i % 2 === 0)
          c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8F5EE" } };
        const text = String(c.value ?? "");
        if (text === "error" || text === "warning" || text === "ok") {
          c.font = {
            bold: true,
            color: {
              argb: text === "error" ? "FF9B1C1C" : text === "warning" ? "FF7A5200" : "FF1F6B3B",
            },
          };
        }
      });
    });
    headers.forEach((h, i) => {
      ws.getColumn(i + 1).width = /issues|checks|message/i.test(h)
        ? 75
        : /file|geologist/i.test(h)
          ? 38
          : 20;
    });
    ws.autoFilter = {
      from: { row: 4, column: 1 },
      to: { row: Math.max(4, rows.length + 4), column: headers.length },
    };
    return ws;
  };
  const issues = results.flatMap((r) =>
    [...r.fileIssues, ...r.rows.flatMap((row) => row.issues)].map((i) => [
      r.fileName,
      r.sheetName,
      i.excelRow,
      i.column,
      i.severity,
      i.rule,
      i.message,
      i.value,
    ]),
  );
  if (!combined) {
    const total = totals(results, reportSettings);
    sheet(
      "Summary",
      `Sieving validation · ${total.rows} samples · ${total.errors} errors · ${total.warnings} warnings`,
      [
        "File",
        "Sheet",
        "Permit",
        "Geologist",
        "Date",
        "Rows",
        "Errors",
        "Warnings",
        "File setup %",
        "Data %",
        "Accuracy %",
        "Checks",
      ],
      results.map((r) => [
        r.fileName,
        r.sheetName,
        r.permit,
        r.geologist,
        r.date,
        r.rowCount,
        r.errorCount,
        r.warningCount,
        r.setupScore,
        r.dataScore,
        r.accuracy,
        r.checks.map((c) => `• ${c.text}`).join("\n"),
      ]),
    );
    sheet(
      "By geologist",
      "Sieving performance by geologist",
      [
        "Geologist",
        "Files",
        "Sheets",
        "Rows",
        "Errors",
        "Warnings",
        "File setup %",
        "Data %",
        "Accuracy %",
      ],
      byGeologist(results, reportSettings).map((g) => [
        g.geologist,
        g.files,
        g.sheets,
        g.rows,
        g.errors,
        g.warnings,
        g.setupScore,
        g.dataScore,
        g.accuracy,
      ]),
    );
    sheet(
      "Issues",
      "Sieving issues",
      ["File", "Sheet", "Excel row", "Column", "Severity", "Check", "Message", "Value"],
      issues,
    );
  }
  sheet(
    combined ? "Combined data" : "Row by row",
    combined ? "Combined sieving data" : "Sieving row-by-row review",
    ["File", "Sheet", "Excel row", "Status", ...settings.columns.map((c) => c.label), "Issues"],
    results.flatMap((r) =>
      r.rows.map((row, i) => [
        r.fileName,
        r.sheetName,
        row.excelRow,
        row.errors ? "error" : row.warnings ? "warning" : "ok",
        ...settings.columns.map((c) => r.values[i]?.[c.label] ?? ""),
        row.issues.map((i) => `• ${i.message}`).join("\n"),
      ]),
    ),
  );
  if (!combined)
    sheet(
      "Duplicates",
      "Duplicate sample IDs",
      ["File", "Sheet", "Excel row", "Column", "Severity", "Check", "Message", "Value"],
      issues.filter((i) => i[5] === "Duplicates"),
    );
  return new Blob([(await wb.xlsx.writeBuffer()) as ArrayBuffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}
