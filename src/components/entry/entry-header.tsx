import { ArrowDownToLine, ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils";

import { EntryField } from "@/components/entry/entry-field";
import { choicesFor, type EntrySheet } from "@/lib/entry/sheet";
import type { Settings } from "@/lib/validation/engine";

const control =
  "h-10 w-full rounded-md border border-input bg-card px-2 font-mono text-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring";

interface Props {
  sheet: EntrySheet;
  settings: Settings;
  sampleCount: number;
  onHeader: (key: string, value: string) => void;
  onMeta: (key: "grid" | "page", value: string) => void;
  onUnshare: (key: string) => void;
  open: boolean;
  onToggle: () => void;
}

/** The sheet's title block: each value here is written onto every sample when the sheet is exported. */
export function EntryHeader({
  sheet,
  settings,
  sampleCount,
  onHeader,
  onMeta,
  onUnshare,
  open,
  onToggle,
}: Props) {
  const fields = settings.columns.filter((c) => sheet.shared.includes(c.key));
  return (
    <section aria-label="Sheet header" className="rounded-md border border-border bg-card">
      <div
        className={cn(
          "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-4 py-3",
          open && "border-b border-dashed border-border",
        )}
      >
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-3 text-left"
        >
          <ChevronDown
            className={cn(
              "size-5 shrink-0 text-muted-foreground transition-transform",
              !open && "-rotate-90",
            )}
          />
          <span className="min-w-0">
            <span className="block font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">
              Sheet header
            </span>
            <span className="mt-0.5 block text-lg font-semibold">Same for every sample</span>
            <span className="block text-sm text-muted-foreground">
              {open
                ? "Fill it once; it is copied onto each sample in the Excel file."
                : fields
                    .map((c) => sheet.header[c.key] ?? "")
                    .filter((v) => v !== "")
                    .join(" · ") || "Nothing filled in yet"}
            </span>
          </span>
        </button>
        <div className="shrink-0 rounded-md bg-secondary px-3 py-2 text-center">
          <div className="font-mono text-2xl font-medium leading-none">{sampleCount}</div>
          <div className="mt-1 text-xs uppercase tracking-wider text-muted-foreground">
            {sampleCount === 1 ? "sample" : "samples"}
          </div>
        </div>
      </div>
      <div
        hidden={!open}
        className={cn("grid-cols-2 gap-x-4 gap-y-3 p-4 md:grid-cols-4", open && "grid")}
      >
        {fields.map((c) => (
          <div key={c.key} className="min-w-0">
            <div className="mb-1 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1">
              <span className="truncate text-xs font-medium uppercase tracking-wider text-muted-foreground">
                {c.label}
              </span>
              <button
                type="button"
                onClick={() => onUnshare(c.key)}
                title="Enter per sample instead"
                aria-label={`Enter ${c.label} per sample`}
                className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-primary"
              >
                <ArrowDownToLine className="size-3.5" />
              </button>
            </div>
            <EntryField
              colKey={c.key}
              label={c.label}
              value={sheet.header[c.key] ?? ""}
              onChange={(v) => onHeader(c.key, v)}
              choices={choicesFor(settings, c.key)}
              className={control}
              datePicker
            />
          </div>
        ))}
        {(["grid", "page"] as const).map((k) => (
          <div key={k} className="min-w-0">
            <div className="mb-1 truncate text-xs font-medium uppercase tracking-wider text-muted-foreground">
              {k === "grid" ? "Grid" : "Page"}
            </div>
            <input
              aria-label={k === "grid" ? "Grid" : "Page"}
              value={sheet[k]}
              onChange={(e) => onMeta(k, e.target.value)}
              className={control}
            />
          </div>
        ))}
      </div>
    </section>
  );
}
