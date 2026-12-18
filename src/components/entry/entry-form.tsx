import { ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";

import { EntryField } from "@/components/entry/entry-field";
import { BAND_CLASS, worst, type RowState } from "@/components/entry/row-state";
import { VoiceNote } from "@/components/entry/voice-note";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { GridColumn } from "@/components/entry/entry-grid";
import {
  NOTES_KEY,
  requirementFor,
  rowHasData,
  type EntryRow,
  type Section,
} from "@/lib/entry/sheet";
import type { Settings } from "@/lib/validation/engine";

interface Props {
  settings: Settings;
  sections: Section[];
  columns: GridColumn[];
  rows: EntryRow[];
  index: number;
  state: RowState | undefined;
  onSelect: (index: number) => void;
  onChange: (key: string, value: string) => void;
  onNext: () => void;
  onDelete: () => void;
}

const control =
  "h-11 w-full rounded-md border border-input bg-card px-2 font-mono text-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-destructive";

/** One sample at a time, with large fields: the view for a phone in the field. */
export function EntryForm({
  settings,
  sections,
  columns,
  rows,
  index,
  state,
  onSelect,
  onChange,
  onNext,
  onDelete,
}: Props) {
  const row = rows[index] ?? {};
  const filled = rows.map((r, i) => (rowHasData(r) ? i : -1)).filter((i) => i >= 0);
  const position = filled.indexOf(index);
  const before = [...filled].reverse().find((i) => i < index);
  const after = filled.find((i) => i > index);
  const byKey = new Map(columns.map((c) => [c.key, c]));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-md border border-border bg-card p-2">
        <Button
          variant="outline"
          size="icon"
          className="size-11"
          aria-label="Previous sample"
          disabled={before === undefined}
          onClick={() => before !== undefined && onSelect(before)}
        >
          <ChevronLeft />
        </Button>
        <div className="min-w-0 text-center">
          <div className="truncate font-mono text-base font-medium">
            {row["SampleID"] || row["SiteID"] || (position >= 0 ? "Sample" : "New sample")}
          </div>
          <div className="text-xs text-muted-foreground" data-testid="form-position">
            {position >= 0
              ? `Sample ${position + 1} of ${filled.length}`
              : `New · ${filled.length} entered`}
            {state && state.errors > 0
              ? ` · ${state.errors} to fix`
              : state && state.warnings > 0
                ? ` · ${state.warnings} to check`
                : position >= 0
                  ? " · OK"
                  : ""}
          </div>
        </div>
        <Button
          variant="outline"
          size="icon"
          className="size-11"
          aria-label="Next entered sample"
          disabled={after === undefined}
          onClick={() => after !== undefined && onSelect(after)}
        >
          <ChevronRight />
        </Button>
      </div>

      {sections.map((s, si) => (
        <section
          key={`${s.label}${si}`}
          aria-label={s.label}
          className="overflow-hidden rounded-md border border-border bg-card"
        >
          <h3
            className={cn(
              "px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-primary-foreground",
              BAND_CLASS[s.label],
            )}
          >
            {s.label}
          </h3>
          <div className="grid grid-cols-2 gap-x-3 gap-y-3 p-3 sm:grid-cols-3 lg:grid-cols-4">
            {s.keys.map((key) => {
              const c = byKey.get(key);
              if (!c) return null;
              const issues = state?.byKey.get(key);
              const level = worst(issues);
              const need = requirementFor(settings, row, key);
              return (
                <div key={key} className={cn("min-w-0", key === NOTES_KEY && "col-span-full")}>
                  <div className="mb-1 truncate text-xs font-medium text-muted-foreground">
                    {c.label}
                    {need === "R" && (
                      <span className="text-destructive" title="Required">
                        {" "}
                        *
                      </span>
                    )}
                    {need === "B" && <span className="font-normal"> · leave blank</span>}
                  </div>
                  {key === NOTES_KEY ? (
                    <VoiceNote
                      label={c.label}
                      value={row[key] ?? ""}
                      onChange={(v) => onChange(key, v)}
                    />
                  ) : (
                    <EntryField
                      colKey={key}
                      label={c.label}
                      value={row[key] ?? ""}
                      onChange={(v) => onChange(key, v)}
                      choices={c.choices}
                      invalid={level === "error"}
                      className={cn(control, level === "warning" && "border-warning-foreground/60")}
                      datePicker
                    />
                  )}
                  {issues?.map((issue, i) => (
                    <p
                      key={i}
                      className={cn(
                        "mt-1 text-xs break-words",
                        issue.severity === "error" ? "text-destructive" : "text-warning-foreground",
                      )}
                    >
                      {issue.message}
                    </p>
                  ))}
                </div>
              );
            })}
          </div>
        </section>
      ))}

      <div className="sticky bottom-0 z-10 -mx-4 grid grid-cols-[auto_minmax(0,1fr)] gap-2 border-t border-border bg-background/95 px-4 py-3 sm:mx-0 sm:px-0">
        <Button
          variant="outline"
          className="h-12"
          onClick={onDelete}
          disabled={!rowHasData(row)}
          aria-label="Delete this sample"
        >
          <Trash2 />
        </Button>
        <Button className="h-12 text-base" onClick={onNext}>
          <Plus /> Next sample
        </Button>
      </div>
    </div>
  );
}
