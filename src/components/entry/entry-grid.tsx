import { memo, useMemo, useRef, useState } from "react";
import { ArrowUpToLine, ListOrdered, Mic, Trash2 } from "lucide-react";

import { EntryField } from "@/components/entry/entry-field";
import { BAND_CLASS, worst, type RowState } from "@/components/entry/row-state";
import { cn } from "@/lib/utils";
import {
  NOTES_KEY,
  SERIES_KEYS,
  SHARED_CANDIDATES,
  fillModeFor,
  fillValues,
  pasteBlock,
  rowHasData,
  withSiteId,
  type EntryRow,
  type FillMode,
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
  /** the cell last typed in or clicked: it carries the fill handle */
  active: { row: number; key: string } | null;
  onActive: (row: number, key: string) => void;
  /** fill a column from one row down to another (both counted from 0) */
  onFill: (key: string, from: number, to: number, mode: FillMode) => void;
}
interface Drag {
  r: number;
  c: number;
  to: number;
  x: number;
  y: number;
  /** Alt or Ctrl held: do the opposite of the column's usual fill */
  other: boolean;
}

const cellClass =
  "h-9 w-full bg-transparent px-2 font-mono text-xs focus:bg-accent/60 focus:outline-hidden focus:ring-2 focus:ring-inset focus:ring-ring";

/**
 * Excel-style entry: Enter and arrows move, Ctrl+D copies the cell above, a pasted block fills
 * across and down, and the square on the corner of the current cell is dragged down to fill.
 */
export function EntryGrid({
  sections,
  columns,
  rows,
  states,
  setRows,
  onShare,
  onSeries,
  onDictate,
  active,
  onActive,
  onFill,
}: Props) {
  const keys = useMemo(() => columns.map((c) => c.key), [columns]);
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const activeCol = active ? keys.indexOf(active.key) : -1;
  const modeOf = (key: string, other: boolean): FillMode => {
    const usual = fillModeFor(key);
    return other ? (usual === "series" ? "copy" : "series") : usual;
  };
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
  function onFocus(e: React.FocusEvent<HTMLTableSectionElement>) {
    const at = (e.target as HTMLElement).dataset["cell"];
    if (!at) return;
    const [r = 0, c = 0] = at.split(":").map(Number);
    const key = keys[c];
    if (key !== undefined && (active?.row !== r || active.key !== key)) onActive(r, key);
  }
  const onHandle = (target: EventTarget): boolean =>
    (target as HTMLElement).closest("[data-fill-handle]") !== null;
  function onPointerDown(e: React.PointerEvent<HTMLTableSectionElement>) {
    if (!active || activeCol < 0 || !onHandle(e.target)) return;
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({
      r: active.row,
      c: activeCol,
      to: active.row,
      x: e.clientX,
      y: e.clientY,
      other: e.altKey || e.ctrlKey || e.metaKey,
    });
  }
  function onPointerMove(e: React.PointerEvent<HTMLTableSectionElement>) {
    if (!drag) return;
    const rect = box.current?.getBoundingClientRect();
    let to = drag.to;
    if (rect && box.current) {
      // near the bottom edge the table scrolls, so a long fill needs no second drag
      if (e.clientY > rect.bottom - 28) box.current.scrollTop += 24;
      const under = document
        .elementFromPoint(
          Math.min(Math.max(e.clientX, rect.left + 60), rect.right - 12),
          Math.min(e.clientY, rect.bottom - 6),
        )
        ?.closest<HTMLElement>("tr[data-row]");
      if (under) to = Math.max(drag.r, Number(under.dataset["row"]));
    }
    setDrag({
      ...drag,
      to,
      x: e.clientX,
      y: e.clientY,
      other: e.altKey || e.ctrlKey || e.metaKey,
    });
  }
  function onPointerUp() {
    if (!drag) return;
    const key = keys[drag.c];
    setDrag(null);
    if (key !== undefined && drag.to > drag.r)
      onFill(key, drag.r, drag.to, modeOf(key, drag.other));
  }
  function onDoubleClick(e: React.MouseEvent<HTMLTableSectionElement>) {
    if (!active || !onHandle(e.target)) return;
    const last = rows.map(rowHasData).lastIndexOf(true);
    if (last > active.row) onFill(active.key, active.row, last, fillModeFor(active.key));
  }
  const dragKey = drag ? keys[drag.c] : undefined;
  const preview =
    drag && dragKey !== undefined && drag.to > drag.r
      ? fillValues(rows, dragKey, drag.r, drag.to - drag.r, modeOf(dragKey, drag.other))
      : null;

  function onPaste(e: React.ClipboardEvent<HTMLTableSectionElement>) {
    const at = (e.target as HTMLElement).dataset["cell"];
    const text = e.clipboardData.getData("text");
    if (!at || (!text.includes("\t") && !text.includes("\n"))) return;
    e.preventDefault();
    const [r = 0, c = 0] = at.split(":").map(Number);
    setRows((cur) => pasteBlock(cur, keys, r, c, text));
  }

  return (
    <div
      ref={box}
      className={cn(
        "max-h-[70vh] overflow-auto rounded-md border border-border bg-card",
        drag && "cursor-crosshair select-none",
      )}
    >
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
        <tbody
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          onFocus={onFocus}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => setDrag(null)}
          onDoubleClick={onDoubleClick}
        >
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
              activeCol={active?.row === r ? activeCol : -1}
              fillCol={drag && r > drag.r && r <= drag.to ? drag.c : -1}
            />
          ))}
        </tbody>
      </table>
      {drag && preview && (
        <div
          role="status"
          style={{ left: drag.x + 14, top: drag.y + 14 }}
          className="pointer-events-none fixed z-50 rounded-md bg-foreground px-2 py-1 font-mono text-xs text-background shadow-md"
        >
          {preview.length} {preview.length === 1 ? "row" : "rows"} → {preview.at(-1) || "blank"}
        </div>
      )}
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
  /** column of the current cell when it is in this row, else -1 */
  activeCol: number;
  /** column being filled when this row is inside the drag, else -1 */
  fillCol: number;
}
const GridRow = memo(
  function GridRow({ r, row, columns, state, setRows, onDictate, activeCol, fillCol }: RowProps) {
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
      <tr data-testid="entry-row" data-row={r} className={cn(filled && "bg-background/60")}>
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
                ci === activeCol && "relative",
                ci === fillCol &&
                  "bg-primary/20 outline outline-1 -outline-offset-1 outline-primary",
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
              {ci === activeCol && (
                <span
                  data-fill-handle
                  role="button"
                  aria-label={`Fill down from row ${r + 1} ${c.label}`}
                  title="Drag down to fill the rows below. Double-click to fill down to the last sample."
                  className="absolute -right-1.5 -bottom-1.5 z-[5] size-3 cursor-crosshair touch-none rounded-[3px] border-2 border-card bg-primary pointer-coarse:size-5"
                />
              )}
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
  (a, b) =>
    a.row === b.row &&
    a.sig === b.sig &&
    a.columns === b.columns &&
    a.r === b.r &&
    a.activeCol === b.activeCol &&
    a.fillCol === b.fillCol,
);
