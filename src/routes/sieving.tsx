import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import { AppHeader } from "@/components/app-header";
import { Button } from "@/components/ui/button";
import { readWorkbook, downloadBlob } from "@/lib/validation/excel";
import { accuracyNote, totals, byGeologist, type FileInput } from "@/lib/validation/engine";
import { validateSieving, reportSettings, SIEVING_SETTINGS } from "@/lib/sieving/engine";
import { buildSievingReport } from "@/lib/sieving/excel";
export const Route = createFileRoute("/sieving")({
  head: () => ({
    meta: [
      { title: "Sieving validation — Field Data Validator" },
      {
        name: "description",
        content:
          "Check daily Sieving Tracking sheets offline, review accuracy and export detailed Excel reports.",
      },
      { property: "og:title", content: "Sieving validation — Field Data Validator" },
      {
        property: "og:description",
        content:
          "Validate sieving tracking sheets and review sample quality and geologist performance.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SievingPage,
});
const percent = (v: number | null) => (v === null ? "n/a" : `${v.toFixed(2)}%`);
function SievingPage() {
  const [files, setFiles] = useState<FileInput[]>([]),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  const results = useMemo(() => validateSieving(files), [files]),
    total = totals(results, reportSettings);
  async function upload(list: FileList | null) {
    if (!list?.length) return;
    setBusy(true);
    setNotice("");
    const added: FileInput[] = [];
    const failed: string[] = [];
    for (const file of Array.from(list))
      try {
        added.push(await readWorkbook(file.name, await file.arrayBuffer()));
      } catch {
        failed.push(file.name);
      }
    setFiles((prev) => [
      ...prev.filter((p) => !added.some((a) => a.fileName === p.fileName)),
      ...added,
    ]);
    setNotice(
      failed.length
        ? `Could not read: ${failed.join(", ")}. Other files were loaded.`
        : `Loaded ${added.length} workbook${added.length === 1 ? "" : "s"}.`,
    );
    setBusy(false);
    if (ref.current) ref.current.value = "";
  }
  async function exportReport(combined = false) {
    setBusy(true);
    try {
      downloadBlob(
        await buildSievingReport(results, combined),
        combined ? "Combined_Sieving_Data.xlsx" : "Sieving_Validation_Report.xlsx",
      );
    } catch {
      setNotice("Could not prepare the Excel file. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="min-h-screen">
      <AppHeader>
        <Button
          variant="secondary"
          disabled={busy || !results.length}
          onClick={() => void exportReport()}
        >
          <Download />
          Export sieving report
        </Button>
        <Button
          variant="secondary"
          disabled={busy || !results.length}
          onClick={() => void exportReport(true)}
        >
          Export combined data
        </Button>
      </AppHeader>
      <main className="mx-auto max-w-[1500px] space-y-6 px-4 py-8 sm:px-6">
        <section className="rounded-md border border-border bg-card p-6">
          <p className="text-xs uppercase tracking-widest text-muted-foreground">
            Daily sample preparation QC
          </p>
          <h2 className="mt-2 text-2xl font-semibold">Sieving validation</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Upload your Sieving Tracking Sheet workbooks. Checks run on this device; nothing is sent
            online.
          </p>
          <p className="mt-2 font-mono text-xs text-muted-foreground">
            DDMMYYYY_Sieving Tracking Sheet_PR&lt;permit&gt;_&lt;INITIALS&gt;.xlsx
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Button disabled={busy} onClick={() => ref.current?.click()}>
              <Upload />
              {busy ? "Preparing…" : "Choose sieving Excel files"}
            </Button>
            <Button
              variant="outline"
              disabled={busy || !files.length}
              onClick={() => {
                setFiles([]);
                setNotice("");
              }}
            >
              Clear sieving files
            </Button>
          </div>
          <input
            ref={ref}
            type="file"
            multiple
            accept=".xlsx,.xls"
            aria-label="Choose sieving workbooks"
            className="sr-only"
            onChange={(e) => void upload(e.target.files)}
          />
          {notice && (
            <p role="status" className="mt-3 text-sm">
              {notice}
            </p>
          )}
          <p className="mt-4 text-xs text-muted-foreground">
            Expected sheet: {SIEVING_SETTINGS.sheetName} · Headers in row{" "}
            {SIEVING_SETTINGS.headerRow}. Workbook “Look Up” lists override the supplied technician,
            geologist and permit lists. QAQC position checks are off, as in your script.
          </p>
        </section>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
          {[
            ["Files", total.files],
            ["Samples", total.rows],
            ["Errors", total.errors],
            ["Warnings", total.warnings],
            ["Data quality", percent(total.dataScore)],
            ["Accuracy", percent(total.accuracy)],
          ].map(([label, value]) => (
            <div key={label} className="rounded-md border border-border bg-card p-4">
              <p className="text-xs uppercase text-muted-foreground">{label}</p>
              <p className="mt-2 font-mono text-2xl">{value}</p>
            </div>
          ))}
        </div>
        <p className="text-sm text-muted-foreground">{accuracyNote(reportSettings)}</p>
        {!results.length && (
          <p className="rounded-md border border-dashed border-border p-8 text-center text-muted-foreground">
            Choose Excel files to see per-sheet results, geologist performance and row-by-row
            issues.
          </p>
        )}
        {results.map((r, i) => (
          <section
            key={`${r.fileName}-${i}`}
            className="rounded-md border border-border bg-card p-5"
          >
            <h3 className="break-all font-semibold">{r.fileName}</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {r.sheetName} · PR{r.permit || "—"} · {r.geologist || "—"} · {r.date || "—"}
            </p>
            <p className="mt-3 font-mono text-sm">
              {r.rowCount} rows · {r.errorCount} errors · {r.warningCount} warnings · Setup{" "}
              {percent(r.setupScore)} · Data {percent(r.dataScore)} · Accuracy {percent(r.accuracy)}
            </p>
            <ul className="mt-4 space-y-2 text-sm">
              {r.checks.map((c, j) => (
                <li
                  key={j}
                  className={
                    c.status === "fail"
                      ? "text-destructive"
                      : c.status === "warn"
                        ? "text-warning-foreground"
                        : "text-success"
                  }
                >
                  • {c.text}
                </li>
              ))}
            </ul>
            <details className="mt-5">
              <summary className="cursor-pointer font-medium">
                Row by row — {r.rowCount} samples
              </summary>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr>
                      {["Excel row", "SampleID", "Sample type", "Status", "Issues"].map((h) => (
                        <th key={h} className="border-b border-border p-2">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {r.rows.map((row) => (
                      <tr key={row.excelRow}>
                        <td className="p-2">{row.excelRow}</td>
                        <td className="p-2 font-mono">{row.sampleId}</td>
                        <td className="p-2">{row.sampleType}</td>
                        <td className="p-2">
                          {row.errors ? "error" : row.warnings ? "warning" : "ok"}
                        </td>
                        <td className="min-w-80 p-2">
                          {row.issues.length
                            ? row.issues.map((issue, k) => <p key={k}>• {issue.message}</p>)
                            : "All checks passed"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </section>
        ))}
        {!!results.length && (
          <section className="rounded-md border border-border bg-card p-5">
            <h3 className="font-semibold">By geologist</h3>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr>
                    {["Geologist", "Samples", "Errors", "Warnings", "Accuracy"].map((h) => (
                      <th key={h} className="p-2">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {byGeologist(results, reportSettings).map((g) => (
                    <tr key={g.geologist}>
                      <td className="p-2">{g.geologist}</td>
                      <td className="p-2">{g.rows}</td>
                      <td className="p-2">{g.errors}</td>
                      <td className="p-2">{g.warnings}</td>
                      <td className="p-2">{percent(g.accuracy)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
