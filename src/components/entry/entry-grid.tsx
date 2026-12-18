import { memo, useMemo } from "react";
import { ArrowUpToLine, ListOrdered, Mic, Trash2 } from "lucide-react";

import { EntryField } from "@/components/entry/entry-field";
import { BAND_CLASS, worst, type RowState } from "@/components/entry/row-state";
import { cn } from "@/lib/utils";
import {
  NOTES_KEY,
  SERIES_KEYS,
  SHARED_CANDIDATES,
  pasteBlock,
  rowHasData,
  withSiteId,
  type EntryRow,
  type Section,
} from "@/lib/entry/sheet";

export interface GridColumn {
  key: string;
  label: string;
  section: string;
  choices: string[];
}
interface Props {
  sections: Section[];
  columns: GridColumn[];
  rows: EntryRow[];
  states: Map<number, RowState>;
  setRows: (change: (rows: EntryRow[]) => EntryRow[]) => void;
  onShare: (key: string) => void;
  onSeries: (key: string) => void;
  onDictate: (row: number) => void;
}

const cellClass =
  "h-9 w-full bg-transparent px-2 font-mono text-xs focus:bg-accent/60 focus:outline-hidden focus:ring-2 focus:ring-inset focus:ring-ring";

/** Excel-style entry: Enter and arrows move, Ctrl+D copies the cell above, a pasted block fills across and down. */
export function EntryGrid({
  sections,
  columns,
  rows,
  states,
  setRows,
  onShare,
  onSeries,
  onDictate,
}: Props) {
  const keys = useMemo(() => columns.map((c) => c.key), [columns]);
  const widths = useMemo(
    () =>
      columns.map((c) => {
        if (c.key === NOTES_KEY) return "34ch";
        const longest = Math.max(
          c.label.length + 4,
          ...rows.map((r) => (r[c.key] ?? "").length),
          ...c.choices.map((o) => o.length + 3),
          6,
        );
        return `${Math.min(longest, 28) + 3}ch`;
      }),
    [columns, rows],
  );
  const focus = (r: number, c: number) =>
    document.querySelector<HTMLElement>(`[data-cell="${r}:${c}"]`)?.focus();

  function onKeyDown(e: React.KeyboardEvent<HTMLTableSectionElement>) {
    const at = (e.target as HTMLElement).dataset["cell"];
    if (!at) return;
    const [r = 0, c = 0] = at.split(":").map(Number);
    const key = keys[c];
    const isSelect = e.target instanceof HTMLSelectElement;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d" && r > 0 && key !== undefined) {
      e.preventDefault();
      setRows((cur) =>
        cur.map((row, i) => (i === r ? { ...row, [key]: cur[r - 1]?.[key] ?? "" } : row)),
      );
    } else if (e.key === "Enter" || (e.key === "ArrowDown" && !isSelect)) {
      e.preventDefault();
      if (r === rows.length - 1) setRows((cur) => [...cur, {}]);
      requestAnimationFrame(() => focus(r + 1, c));
    } else if (e.key === "ArrowUp" && !isSelect) {
      e.preventDefault();
      focus(r - 1, c);
    }
  }
  function onPaste(e: React.ClipboardEvent<HTMLTableSectionElement>) {
    const at = (e.target as HTMLElement).dataset["cell"];
    const text = e.clipboardData.getData("text");
    if (!at || (!text.includes("\t") && !text.includes("\n"))) return;
    e.preventDefault();
    const [r = 0, c = 0] = at.split(":").map(Number);
    setRows((cur) => pasteBlock(cur, keys, r, c, text));
  }

  return (
    <div className="max-h-[70vh] overflow-auto rounded-md border border-border bg-card">
      <table className="w-max min-w-full border-separate border-spacing-0 text-xs">
        <thead className="sticky top-0 z-20">
          <tr>
            <th
              rowSpan={2}
              className="sticky left-0 z-30 w-12 border-b border-border bg-secondary font-mono text-[11px] font-medium text-muted-foreground"
            >
              #
            </th>
            {sections.map((s, i) => (
              <th
                key={`${s.label}${i}`}
                colSpan={s.keys.length}
                className={cn(
                  "border-l border-card px-2 py-1 text-left text-[11px] font-semibold uppercase tracking-[0.16em] text-primary-foreground",
                  BAND_CLASS[s.label],
                )}
              >
                {s.label}
              </th>
            ))}
            <th
              rowSpan={2}
              className="w-9 border-b border-border bg-secondary"
              aria-label="Row actions"
            />
          </tr>
          <tr>
            {columns.map((c, i) => (
              <th
                key={c.key}
                style={{ width: widths[i], minWidth: widths[i] }}
                className="border-b border-l border-border bg-secondary px-2 py-1.5 text-left font-medium whitespace-nowrap"
              >
                <span className="flex items-center justify-between gap-1">
                  <span className="truncate">{c.label}</span>
                  {SERIES_KEYS.includes(c.key) && (
                    <button
                      type="button"
                      onClick={() => onSeries(c.key)}
                      title="Number the blank cells, counting up from the value above"
                      aria-label={`Number ${c.label} as a series`}
                      className="shrink-0 text-muted-foreground hover:text-primary"
                    >
                      <ListOrdered className="size-3.5" />
                    </button>
                  )}
                  {SHARED_CANDIDATES.includes(c.key) && (
                    <button
                      type="button"
                      onClick={() => onShare(c.key)}
                      title="Same for every sample — move to the sheet header"
                      aria-label={`Move ${c.label} to the sheet header`}
                      className="shrink-0 text-muted-foreground hover:text-primary"
                    >
                      <ArrowUpToLine className="size-3.5" />
                    </button>
                  )}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody onKeyDown={onKeyDown} onPaste={onPaste}>
          {rows.map((row, r) => (
            <GridRow
              key={r}
              r={r}
              row={row}
              columns={columns}
              state={states.get(r)}
              sig={states.get(r)?.sig ?? ""}
              setRows={setRows}
              onDictate={onDictate}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface RowProps {
  r: number;
  row: EntryRow;
  columns: GridColumn[];
  state: RowState | undefined;
  sig: string;
  setRows: Props["setRows"];
  onDictate: (row: number) => void;
}
const GridRow = memo(
  function GridRow({ r, row, columns, state, setRows, onDictate }: RowProps) {
    const filled = rowHasData(row);
    const change = (key: string, value: string) =>
      setRows((cur) =>
        cur.map((x, i) => {
          if (i !== r) return x;
          const next = { ...x, [key]: value };
          return key === "Traverse_Num" || key === "Point" ? withSiteId(x, next) : next;
        }),
      );
    return (
      <tr data-testid="entry-row" className={cn(filled && "bg-background/60")}>
        <td className="sticky left-0 z-10 border-b border-border bg-secondary text-center font-mono text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            {r + 1}
            {filled && (
              <span
                className={cn(
                  "size-2 rounded-full",
                  state && state.errors > 0
                    ? "bg-destructive"
                    : state && state.warnings > 0
                      ? "bg-warning"
                      : "bg-success",
                )}
                aria-label={
                  state && state.errors > 0
                    ? "Has errors"
                    : state && state.warnings > 0
                      ? "Has warnings"
                      : "OK"
                }
              />
            )}
          </span>
        </td>
        {columns.map((c, ci) => {
          const issues = state?.byKey.get(c.key);
          const level = worst(issues);
          return (
            <td
              key={c.key}
              title={issues?.map((i) => i.message).join("\n")}
              className={cn(
                "border-b border-l border-border p-0",
                level === "error" && "bg-destructive/15",
                level === "warning" && "bg-warning/40",
              )}
            >
              <div
                className={cn(
                  c.key === NOTES_KEY && "grid grid-cols-[minmax(0,1fr)_auto] items-center",
                )}
              >
                <EntryField
                  colKey={c.key}
                  label={`Row ${r + 1} ${c.label}`}
                  value={row[c.key] ?? ""}
                  onChange={(v) => change(c.key, v)}
                  choices={c.choices}
                  invalid={level === "error"}
                  className={cellClass}
                  cell={`${r}:${ci}`}
                />
                {c.key === NOTES_KEY && (
                  <button
                    type="button"
                    onClick={() => onDictate(r)}
                    aria-label={`Voice note for row ${r + 1}`}
                    title="Speak the note"
                    className="mr-1 shrink-0 rounded p-1 text-primary hover:bg-accent"
                  >
                    <Mic className="size-4" />
                  </button>
                )}
              </div>
            </td>
          );
        })}
        <td className="border-b border-l border-border text-center">
          {filled && (
            <button
              type="button"
              onClick={() => setRows((cur) => cur.filter((_, i) => i !== r))}
              aria-label={`Delete row ${r + 1}`}
              className="p-1 text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="size-3.5" />
            </button>
          )}
        </td>
      </tr>
    );
  },
  (a, b) => a.row === b.row && a.sig === b.sig && a.columns === b.columns && a.r === b.r,
);
