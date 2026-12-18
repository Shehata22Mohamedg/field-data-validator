import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useRef, useState } from "react";
import { CheckCircle2, Download, FileSpreadsheet, TriangleAlert, Upload, XCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  EXPECTED_COLUMNS,
  FILE_NAME_EXAMPLE,
  HEADER_ROW,
  MAX_PLANNED_DISTANCE_M,
  REQUIRED_SHEET_NAME,
  totals,
  validateFiles,
  type CheckLine,
  type FileInput,
  type SheetResult,
} from "@/lib/validation/engine";
import { buildReport, downloadBlob, readWorkbook } from "@/lib/validation/excel";

const SHOW = ["all", "errors", "warnings", "ok"] as const;
type Show = (typeof SHOW)[number];

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): { show?: Show } => {
    const show = SHOW.find((s) => s === search["show"]);
    return show && show !== "all" ? { show } : {};
  },
  head: () => ({
    meta: [
      { title: "Field Data Validator — check daily capture sheets" },
      {
        name: "description",
        content:
          "Upload daily Field Data Capture sheets and get a per-sheet summary, accuracy and row-by-row validation.",
      },
      { property: "og:title", content: "Field Data Validator — check daily capture sheets" },
      {
        property: "og:description",
        content:
          "Upload daily Field Data Capture sheets and get a per-sheet summary, accuracy and row-by-row validation.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

function StatusIcon({ status }: { status: CheckLine["status"] }) {
  if (status === "pass") return <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-label="Passed" />;
  if (status === "warn")
    return <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning-foreground" aria-label="Warning" />;
  return <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-label="Failed" />;
}

function Accuracy({ value }: { value: number | null }) {
  if (value === null) return <span className="text-muted-foreground">n/a</span>;
  return (
    <div className="min-w-24">
      <div className="font-mono text-base font-medium">{value.toFixed(2)}%</div>
      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div
          className={cn("h-full", value >= 99 ? "bg-success" : value >= 95 ? "bg-warning" : "bg-destructive")}
          style={{ width: `${Math.max(2, value)}%` }}
        />
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "bad" | "warn" }) {
  return (
    <div className="border-l border-border px-4 py-1 first:border-l-0 first:pl-0">
      <div className="text-xs uppercase tracking-wider text-muted-foreground">{label}</div>
      <div
        className={cn(
          "mt-1 font-mono text-2xl font-medium",
          tone === "bad" && "text-destructive",
          tone === "warn" && "text-warning-foreground",
        )}
      >
        {value}
      </div>
    </div>
  );
}

function Index() {
  const { show = "all" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<FileInput[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const [selected, setSelected] = useState(0);

  const results = useMemo(() => validateFiles(files), [files]);
  const sum = useMemo(() => totals(results), [results]);
  const current: SheetResult | undefined = results[Math.min(selected, results.length - 1)];

  async function addFiles(list: FileList | null) {
    if (!list || list.length === 0) return;
    setBusy(true);
    const read: FileInput[] = [];
    const bad: string[] = [];
    for (const file of Array.from(list)) {
      try {
        read.push(await readWorkbook(file.name, await file.arrayBuffer()));
      } catch {
        bad.push(file.name);
      }
    }
    setFiles((prev) => [...prev.filter((p) => !read.some((r) => r.fileName === p.fileName)), ...read]);
    setFailed(bad);
    setBusy(false);
    if (inputRef.current) inputRef.current.value = "";
  }

  async function download() {
    const blob = await buildReport(results);
    downloadBlob(blob, "Field_Data_Validation_Report.xlsx");
  }

  const visibleRows = (current?.rows ?? []).filter((row) =>
    show === "errors"
      ? row.errors > 0
      : show === "warnings"
        ? row.errors === 0 && row.warnings > 0
        : show === "ok"
          ? row.issues.length === 0
          : true,
  );

  return (
    <div className="min-h-screen">
      <header className="border-b border-border bg-primary text-primary-foreground">
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-end justify-between gap-4 px-6 py-6">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.2em] opacity-70">Soil sampling · data entry QC</p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight">Field Data Validator</h1>
          </div>
          {results.length > 0 && (
            <div className="flex gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  setFiles([]);
                  setFailed([]);
                  setSelected(0);
                }}
              >
                Clear
              </Button>
              <Button variant="secondary" onClick={download}>
                <Download /> Download Excel report
              </Button>
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-[1500px] space-y-8 px-6 py-8">
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void addFiles(e.dataTransfer.files);
          }}
          className={cn(
            "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed border-border bg-card px-6 py-8 text-center transition-colors hover:border-primary",
            dragging && "border-primary bg-accent",
          )}
        >
          <Upload className="size-6 text-primary" />
          <span className="font-medium">
            {busy ? "Reading files…" : "Drop daily Field Data Capture sheets here, or click to choose"}
          </span>
          <span className="text-sm text-muted-foreground">
            Excel files (.xlsx), several at once. Files stay on this computer.
          </span>
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx"
            multiple
            className="sr-only"
            aria-label="Choose Excel files"
            onChange={(e) => void addFiles(e.target.files)}
          />
        </label>
        {failed.length > 0 && (
          <p role="alert" className="text-sm text-destructive">
            Could not read: {failed.join(", ")}
          </p>
        )}

        {results.length === 0 ? (
          <section className="grid gap-6 md:grid-cols-2">
            <div>
              <h2 className="text-lg font-semibold">What gets checked</h2>
              <ul className="mt-3 space-y-2 text-sm">
                <li>
                  File name follows <span className="font-mono">{FILE_NAME_EXAMPLE}</span>, and the data sheet is
                  named “{REQUIRED_SHEET_NAME}”.
                </li>
                <li>Date, permit and geologist in the file name match the data inside the file.</li>
                <li>
                  Column names are in row {HEADER_ROW}, spelled and ordered exactly as the {EXPECTED_COLUMNS.length}{" "}
                  standard columns.
                </li>
                <li>Every sample is less than {MAX_PLANNED_DISTANCE_M} m from its planned point.</li>
                <li>
                  All rules of the validation guide: required and blank fields by sample type, code lists, formats,
                  duplicates, sequence order, field duplicates against their parent and QAQC positions.
                </li>
              </ul>
            </div>
            <div>
              <h2 className="text-lg font-semibold">Expected columns, in order</h2>
              <p className="mt-3 font-mono text-xs leading-6 text-muted-foreground">{EXPECTED_COLUMNS.join(" · ")}</p>
            </div>
          </section>
        ) : (
          <>
            <section aria-label="Totals" className="grid grid-cols-2 gap-y-4 rounded-md border border-border bg-card p-4 sm:grid-cols-3 lg:grid-cols-6">
              <Stat label="Files" value={String(sum.files)} />
              <Stat label="Sheets" value={String(sum.sheets)} />
              <Stat label="Rows" value={String(sum.rows)} />
              <Stat label="Errors" value={String(sum.errors)} {...(sum.errors > 0 ? { tone: "bad" as const } : {})} />
              <Stat label="Warnings" value={String(sum.warnings)} {...(sum.warnings > 0 ? { tone: "warn" as const } : {})} />
              <Stat label="Overall accuracy" value={sum.accuracy === null ? "n/a" : `${sum.accuracy.toFixed(2)}%`} />
            </section>

            <section>
              <h2 className="text-lg font-semibold">Summary by sheet</h2>
              <div className="mt-3 overflow-x-auto rounded-md border border-border bg-card">
                <table className="w-full min-w-[1100px] text-sm">
                  <thead className="bg-secondary text-left text-xs uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">File / sheet</th>
                      <th className="px-3 py-2 font-medium">Permit</th>
                      <th className="px-3 py-2 font-medium">Geo</th>
                      <th className="px-3 py-2 font-medium">Date</th>
                      <th className="px-3 py-2 font-medium">Rows</th>
                      <th className="px-3 py-2 font-medium">Accuracy</th>
                      <th className="px-3 py-2 font-medium">Validations</th>
                    </tr>
                  </thead>
                  <tbody>
                    {results.map((r, i) => (
                      <tr
                        key={`${r.fileName}|${r.sheetName}`}
                        data-testid="summary-row"
                        className={cn("border-t border-border align-top", current === r && "bg-accent/40")}
                      >
                        <td className="max-w-72 px-3 py-3">
                          <div className="flex items-start gap-2">
                            <FileSpreadsheet className="mt-0.5 size-4 shrink-0 text-primary" />
                            <div className="min-w-0">
                              <div className="break-words font-medium">{r.fileName}</div>
                              <div className="text-muted-foreground">Sheet: {r.sheetName}</div>
                              {r.line && <div className="text-muted-foreground">Line: {r.line}</div>}
                              <Button
                                variant="outline"
                                size="sm"
                                className="mt-2"
                                onClick={() => {
                                  setSelected(i);
                                  document.getElementById("rows")?.scrollIntoView({ behavior: "smooth" });
                                }}
                              >
                                View rows
                              </Button>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3 font-mono">{r.permit || "—"}</td>
                        <td className="px-3 py-3 font-mono">{r.geologist || "—"}</td>
                        <td className="px-3 py-3 font-mono whitespace-nowrap">{r.date || "—"}</td>
                        <td className="px-3 py-3 font-mono whitespace-nowrap">
                          {r.rowCount}
                          <div className="text-xs text-muted-foreground">{r.rowsWithErrors} with errors</div>
                        </td>
                        <td className="px-3 py-3">
                          <Accuracy value={r.accuracy} />
                          <div className="mt-1 text-xs text-muted-foreground">
                            {r.errorCount} errors · {r.warningCount} warnings
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <ul className="space-y-1">
                            {r.checks.map((c) => (
                              <li key={c.text} className="flex gap-2">
                                <StatusIcon status={c.status} />
                                <span className="break-words">{c.text}</span>
                              </li>
                            ))}
                          </ul>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {current && (
              <section id="rows" className="scroll-mt-4">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-lg font-semibold">Row by row</h2>
                    <p className="break-words text-sm text-muted-foreground">
                      {current.fileName} · sheet {current.sheetName}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {results.length > 1 && (
                      <select
                        aria-label="Sheet to show"
                        className="h-8 max-w-72 rounded-md border border-input bg-card px-2 text-sm"
                        value={Math.min(selected, results.length - 1)}
                        onChange={(e) => setSelected(Number(e.target.value))}
                      >
                        {results.map((r, i) => (
                          <option key={`${r.fileName}|${r.sheetName}`} value={i}>
                            {r.fileName} · {r.sheetName}
                          </option>
                        ))}
                      </select>
                    )}
                    <div role="group" aria-label="Rows to show" className="flex rounded-md border border-input bg-card p-0.5">
                      {SHOW.map((s) => (
                        <button
                          key={s}
                          type="button"
                          aria-pressed={show === s}
                          onClick={() => void navigate({ to: ".", search: s === "all" ? {} : { show: s } })}
                          className={cn(
                            "rounded px-3 py-1 text-sm capitalize",
                            show === s ? "bg-primary text-primary-foreground" : "hover:bg-secondary",
                          )}
                        >
                          {s === "ok" ? "OK" : s}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {current.fileIssues.length > 0 && (
                  <ul className="mt-3 space-y-1 rounded-md border border-border bg-card p-3 text-sm">
                    {current.fileIssues.map((issue, i) => (
                      <li key={i} className="flex gap-2">
                        <StatusIcon status={issue.severity === "error" ? "fail" : "warn"} />
                        <span className="break-words">
                          <span className="font-medium">{issue.rule}:</span> {issue.message}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="mt-3 overflow-x-auto rounded-md border border-border bg-card">
                  <table className="w-full min-w-[900px] text-sm">
                    <thead className="bg-secondary text-left text-xs uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-medium">Row</th>
                        <th className="px-3 py-2 font-medium">Num</th>
                        <th className="px-3 py-2 font-medium">SiteID</th>
                        <th className="px-3 py-2 font-medium">SampleID</th>
                        <th className="px-3 py-2 font-medium">Type</th>
                        <th className="px-3 py-2 font-medium">Status</th>
                        <th className="px-3 py-2 font-medium">Issues</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleRows.map((row) => (
                        <tr key={row.excelRow} data-testid="data-row" className="border-t border-border align-top">
                          <td className="px-3 py-2 font-mono">{row.excelRow}</td>
                          <td className="px-3 py-2 font-mono">{row.num}</td>
                          <td className="px-3 py-2 font-mono whitespace-nowrap">{row.siteId}</td>
                          <td className="px-3 py-2 font-mono">{row.sampleId}</td>
                          <td className="px-3 py-2 font-mono">{row.sampleType}</td>
                          <td className="px-3 py-2">
                            <span
                              className={cn(
                                "inline-block rounded px-2 py-0.5 text-xs font-medium",
                                row.errors > 0
                                  ? "bg-destructive text-destructive-foreground"
                                  : row.warnings > 0
                                    ? "bg-warning text-warning-foreground"
                                    : "bg-success text-primary-foreground",
                              )}
                            >
                              {row.errors > 0 ? "Error" : row.warnings > 0 ? "Warning" : "OK"}
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            {row.issues.length > 0 && (
                              <ul className="space-y-1">
                                {row.issues.map((issue, i) => (
                                  <li key={i} className="flex gap-2">
                                    <StatusIcon status={issue.severity === "error" ? "fail" : "warn"} />
                                    <span className="break-words">{issue.message}</span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </td>
                        </tr>
                      ))}
                      {visibleRows.length === 0 && (
                        <tr>
                          <td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">
                            No rows to show for this filter.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
