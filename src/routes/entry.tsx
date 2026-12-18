import { createFileRoute } from "@tanstack/react-router";
import { useDeferredValue, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  CheckCircle2,
  Download,
  FilePlus2,
  Plus,
  TriangleAlert,
  Upload,
  WandSparkles,
  WifiOff,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { AppHeader } from "@/components/app-header";
import { EntryForm } from "@/components/entry/entry-form";
import { EntryGrid, type GridColumn } from "@/components/entry/entry-grid";
import { EntryHeader } from "@/components/entry/entry-header";
import { FillDialog } from "@/components/entry/fill-dialog";
import type { RowState } from "@/components/entry/row-state";
import { VoiceNote } from "@/components/entry/voice-note";
import { VoiceSetup } from "@/components/entry/voice-setup";
import { useValidation } from "@/components/validation-store";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import {
  NOTES_KEY,
  blankRows,
  choicesFor,
  distinctValues,
  fillDown,
  fillSeries,
  fromFileInput,
  newSheet,
  nextSample,
  rowHasData,
  rowSections,
  sectionOf,
  shareColumn,
  sheetFileName,
  toFileInput,
  unshareColumn,
  withSiteId,
  type EntryRow,
  type EntrySheet,
  type FillMode,
} from "@/lib/entry/sheet";
import { validateFiles, type CheckLine, type Settings } from "@/lib/validation/engine";
import { downloadBlob, readWorkbook } from "@/lib/validation/excel";

const VIEWS = ["table", "form"] as const;
type View = (typeof VIEWS)[number];

export const Route = createFileRoute("/entry")({
  validateSearch: (search: Record<string, unknown>): { view?: View } => {
    const view = VIEWS.find((v) => v === search["view"]);
    return view ? { view } : {};
  },
  head: () => ({
    meta: [
      { title: "Data entry — Field Data Capture Sheet" },
      {
        name: "description",
        content:
          "Type the day's soil samples on a phone or computer, dictate geological notes, and export the Field Data Capture Sheet to Excel. Works offline.",
      },
      { property: "og:title", content: "Data entry — Field Data Capture Sheet" },
      {
        property: "og:description",
        content:
          "Type the day's soil samples, dictate geological notes, and export the Field Data Capture Sheet to Excel. Works offline.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Entry,
});

const subscribeOnline = (notify: () => void) => {
  window.addEventListener("online", notify);
  window.addEventListener("offline", notify);
  return () => {
    window.removeEventListener("online", notify);
    window.removeEventListener("offline", notify);
  };
};

function Entry() {
  const { entry } = useValidation();
  if (!entry) {
    return (
      <div className="min-h-screen">
        <AppHeader />
        <p className="px-6 py-8 text-sm text-muted-foreground">Opening your sheet…</p>
      </div>
    );
  }
  return <Sheet entry={entry} />;
}

function StatusIcon({ status }: { status: CheckLine["status"] }) {
  if (status === "pass")
    return <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-label="Passed" />;
  if (status === "warn")
    return (
      <TriangleAlert
        className="mt-0.5 size-4 shrink-0 text-warning-foreground"
        aria-label="Warning"
      />
    );
  return <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-label="Failed" />;
}

/** Run the validator on the sheet as it would be exported, and hang its findings on the entry rows. */
function check(sheet: EntrySheet, settings: Settings) {
  const { file, rowIndex } = toFileInput(sheet, settings);
  const result = validateFiles([file], settings)[0];
  const keyOf = new Map(settings.columns.map((c) => [c.label, c.key]));
  const states = new Map<number, RowState>();
  result?.rows.forEach((row, k) => {
    const index = rowIndex[k];
    if (index === undefined) return;
    const byKey = new Map<string, typeof row.issues>();
    for (const issue of row.issues) {
      const key = keyOf.get(issue.column ?? "") ?? issue.column ?? "";
      byKey.set(key, [...(byKey.get(key) ?? []), issue]);
    }
    states.set(index, {
      errors: row.errors,
      warnings: row.warnings,
      byKey,
      sig: row.issues.map((i) => `${i.column}|${i.severity}|${i.message}`).join("\n"),
    });
  });
  return { result, states };
}

function Sheet({ entry }: { entry: EntrySheet }) {
  const { view: chosen } = Route.useSearch();
  const navigate = Route.useNavigate();
  const isMobile = useIsMobile();
  const view: View = chosen ?? (isMobile ? "form" : "table");
  const { setEntry, settings } = useValidation();
  const online = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
  const inputRef = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState(0);
  const [dictating, setDictating] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState<{ row: number; key: string } | null>(null);
  const [fillOpen, setFillOpen] = useState(false);
  // on a phone the header folds away once it is filled in, so the sample is on the first screen
  const [headerOpen, setHeaderOpen] = useState<boolean | null>(null);

  const deferred = useDeferredValue(entry);
  const { result, states } = useMemo(() => check(deferred, settings), [deferred, settings]);
  const sections = useMemo(() => rowSections(settings, entry.shared), [settings, entry.shared]);
  const columns = useMemo<GridColumn[]>(
    () =>
      settings.columns
        .filter((c) => !entry.shared.includes(c.key))
        .map((c) => ({
          key: c.key,
          label: c.label,
          section: sectionOf(c.key),
          choices: choicesFor(settings, c.key),
        })),
    [settings, entry.shared],
  );
  const fileName = sheetFileName(entry, settings);
  const sampleCount = entry.rows.filter(rowHasData).length;
  const hasData = sampleCount > 0;
  const index = Math.min(selected, entry.rows.length - 1);

  const setRows = (change: (rows: EntryRow[]) => EntryRow[]) =>
    setEntry((prev) => ({ ...prev, rows: change(prev.rows) }));
  const setCell = (row: number, key: string, value: string) =>
    setRows((rows) =>
      rows.map((r, i) => {
        if (i !== row) return r;
        const next = { ...r, [key]: value };
        return key === "Traverse_Num" || key === "Point" ? withSiteId(r, next) : next;
      }),
    );

  const fill = (key: string, from: number, to: number, mode: FillMode) =>
    setRows((rows) => fillDown(rows, key, from, to, mode));

  function addNext() {
    let last = -1;
    entry.rows.forEach((r, i) => {
      if (rowHasData(r)) last = i;
    });
    const at = last + 1;
    setRows((rows) => {
      const next = nextSample(rows);
      const out = [...rows];
      if (at < out.length) out[at] = next;
      else out.push(next);
      return out;
    });
    setSelected(at);
    if (view === "form") window.scrollTo({ top: 0 });
  }

  function share(key: string) {
    const n = distinctValues(entry, key);
    const label = settings.columns.find((c) => c.key === key)?.label ?? key;
    if (
      n > 1 &&
      !window.confirm(
        `${label} has ${n} different values in the rows. Moving it to the header keeps only the most common one. Continue?`,
      )
    )
      return;
    setEntry((prev) => shareColumn(prev, key));
  }

  async function importFile(list: FileList | null) {
    const file = list?.[0];
    if (inputRef.current) inputRef.current.value = "";
    if (!file) return;
    if (
      hasData &&
      !window.confirm(
        "Replace the sheet on screen with the imported file? Export first if you still need it.",
      )
    )
      return;
    setBusy(true);
    try {
      const sheet = fromFileInput(
        await readWorkbook(file.name, await file.arrayBuffer()),
        settings,
      );
      if (!sheet) {
        toast.error("No sheet with the Num and Programme column names was found in this file.");
        return;
      }
      setEntry(sheet);
      setSelected(0);
      toast.success(`Imported ${sheet.rows.filter(rowHasData).length} samples from ${file.name}`);
    } catch {
      toast.error(`Could not read ${file.name}. Choose an Excel file (.xlsx).`);
    } finally {
      setBusy(false);
    }
  }

  async function exportFile() {
    setBusy(true);
    try {
      const { buildCaptureSheet } = await import("@/lib/entry/excel");
      downloadBlob(await buildCaptureSheet(entry, settings), fileName.name);
      if (fileName.complete) toast.success(`Saved ${fileName.name}`);
      else
        toast.warning(
          `Saved, but the file name is incomplete: fill in the ${fileName.missing.join(", ")}.`,
        );
    } catch {
      toast.error("The Excel file could not be created. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen">
      <AppHeader>
        <Button variant="secondary" disabled={busy} onClick={() => inputRef.current?.click()}>
          <Upload /> Import Excel
        </Button>
        <Button variant="secondary" disabled={busy || !hasData} onClick={() => void exportFile()}>
          <Download /> Export Excel
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx"
          className="sr-only"
          aria-label="Choose a capture sheet to import"
          onChange={(e) => void importFile(e.target.files)}
        />
      </AppHeader>

      <main className="mx-auto max-w-[1500px] space-y-4 px-4 py-6 sm:px-6">
        {!online && (
          <p
            role="status"
            className="flex items-center gap-2 rounded-md bg-accent px-3 py-2 text-sm text-accent-foreground"
          >
            <WifiOff className="size-4 shrink-0" /> No internet. Keep working: the sheet stays on
            this device and Export still works.
          </p>
        )}

        <section
          aria-label="This sheet"
          className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3"
        >
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-wider text-muted-foreground">
              Will be saved as
            </p>
            <p className="font-mono text-sm font-medium break-all" data-testid="file-name">
              {fileName.name}
            </p>
            {hasData && result && (
              <p className="mt-1 text-sm text-muted-foreground" data-testid="entry-score">
                <span className={cn(result.errorCount > 0 && "font-medium text-destructive")}>
                  {result.errorCount} errors
                </span>{" "}
                ·{" "}
                <span
                  className={cn(result.warningCount > 0 && "font-medium text-warning-foreground")}
                >
                  {result.warningCount} warnings
                </span>{" "}
                · accuracy {result.accuracy === null ? "n/a" : `${result.accuracy.toFixed(2)}%`}
              </p>
            )}
          </div>
          <Button
            variant="outline"
            size="sm"
            className="shrink-0"
            onClick={() => {
              if (
                hasData &&
                !window.confirm("Start a new empty sheet? Export first if you still need this one.")
              )
                return;
              setEntry(newSheet(settings));
              setSelected(0);
            }}
          >
            <FilePlus2 /> New sheet
          </Button>
        </section>

        <EntryHeader
          sheet={entry}
          settings={settings}
          sampleCount={sampleCount}
          onHeader={(key, value) => {
            if (headerOpen === null) setHeaderOpen(true);
            setEntry((prev) => ({ ...prev, header: { ...prev.header, [key]: value } }));
          }}
          onMeta={(key, value) => setEntry((prev) => ({ ...prev, [key]: value }))}
          onUnshare={(key) => setEntry((prev) => unshareColumn(prev, settings, key))}
          open={headerOpen ?? (!isMobile || !fileName.complete)}
          onToggle={() => setHeaderOpen(!(headerOpen ?? (!isMobile || !fileName.complete)))}
        />

        {hasData && result && (
          <details className="rounded-md border border-border bg-card px-4 py-3 text-sm">
            <summary className="cursor-pointer font-medium">Checks on this sheet</summary>
            <ul className="mt-3 space-y-1">
              {result.checks.map((c) => (
                <li key={c.text} className="flex gap-2">
                  <StatusIcon status={c.status} />
                  <span className="break-words">{c.text}</span>
                </li>
              ))}
            </ul>
          </details>
        )}

        <VoiceSetup />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            aria-label="View"
            className="flex rounded-md border border-input bg-card p-0.5"
          >
            {VIEWS.map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => void navigate({ to: ".", search: { view: v } })}
                className={cn(
                  "rounded px-3 py-1.5 text-sm",
                  view === v ? "bg-primary text-primary-foreground" : "hover:bg-secondary",
                )}
              >
                {v === "table" ? "Table" : "One by one"}
              </button>
            ))}
          </div>
          {view === "table" && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => setFillOpen(true)}>
                <WandSparkles /> Magic fill
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setRows((rows) => [...rows, ...blankRows(10)])}
              >
                <Plus /> 10 rows
              </Button>
              <Button size="sm" onClick={addNext}>
                <Plus /> Next sample
              </Button>
            </div>
          )}
        </div>

        {view === "table" ? (
          <>
            <EntryGrid
              sections={sections}
              columns={columns}
              rows={entry.rows}
              states={states}
              setRows={setRows}
              onShare={share}
              onSeries={(key) => setRows((rows) => fillSeries(rows, key))}
              onDictate={setDictating}
              active={active && active.row < entry.rows.length ? active : null}
              onActive={(row, key) => setActive({ row, key })}
              onFill={fill}
            />
            <p className="text-xs text-muted-foreground">
              Drag the small square on the corner of a cell down to fill the rows below: numbering
              columns count up, the others repeat the value (hold Alt for the opposite), and a
              double-click fills down to the last sample. Enter and the arrow keys move between
              rows, Ctrl+D copies the cell above, and a block copied from Excel can be pasted in.
              Coloured cells show what to fix; point at one to read why.
            </p>
          </>
        ) : (
          <EntryForm
            settings={settings}
            sections={sections}
            columns={columns}
            rows={entry.rows}
            index={index}
            state={states.get(index)}
            onSelect={setSelected}
            onChange={(key, value) => setCell(index, key, value)}
            onNext={addNext}
            onDelete={() => {
              const before = entry.rows.slice(0, index).map(rowHasData).lastIndexOf(true);
              setRows((rows) => (rows.length > 1 ? rows.filter((_, i) => i !== index) : [{}]));
              setSelected(Math.max(0, before));
            }}
          />
        )}
      </main>

      <FillDialog
        open={fillOpen}
        onOpenChange={setFillOpen}
        columns={columns}
        rows={entry.rows}
        active={active}
        onFill={fill}
      />

      <Dialog open={dictating !== null} onOpenChange={(open) => !open && setDictating(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Note for row {dictating === null ? "" : dictating + 1}</DialogTitle>
            <DialogDescription>
              Press Speak, describe the site, then press it again. The words are added to the note.
            </DialogDescription>
          </DialogHeader>
          {dictating !== null && (
            <VoiceNote
              label="Site description"
              value={entry.rows[dictating]?.[NOTES_KEY] ?? ""}
              onChange={(v) => setCell(dictating, NOTES_KEY, v)}
              rows={5}
            />
          )}
          <Button onClick={() => setDictating(null)}>Done</Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
