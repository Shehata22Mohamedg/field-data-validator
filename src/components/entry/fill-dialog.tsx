import { useState } from "react";
import { WandSparkles } from "lucide-react";

import type { GridColumn } from "@/components/entry/entry-grid";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  SERIES_KEYS,
  fillModeFor,
  fillValues,
  rowHasData,
  seriesStep,
  type EntryRow,
  type FillMode,
} from "@/lib/entry/sheet";

const MAX_ROWS = 2000;
const control =
  "h-10 w-full rounded-md border border-input bg-card px-2 font-mono text-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  columns: GridColumn[];
  rows: EntryRow[];
  active: { row: number; key: string } | null;
  onFill: (key: string, from: number, to: number, mode: FillMode) => void;
}

/** Magic fill: pick a column and a range of rows, then count up from the first value or repeat it. */
export function FillDialog(props: Props) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent>{props.open && <FillForm {...props} />}</DialogContent>
    </Dialog>
  );
}

/** The row to start from (counted from 1): the current cell when it holds a value, else the last value in the column. */
function startRow(rows: EntryRow[], key: string, active: Props["active"]): number {
  if (active && active.key === key && (rows[active.row]?.[key] ?? "").trim() !== "")
    return active.row + 1;
  const last = rows.map((r) => (r[key] ?? "").trim() !== "").lastIndexOf(true);
  return last >= 0 ? last + 1 : 1;
}
function endRow(rows: EntryRow[], from: number): number {
  const last = rows.map(rowHasData).lastIndexOf(true) + 1;
  return last > from ? last : from + 10;
}

function FillForm({ onOpenChange, columns, rows, active, onFill }: Props) {
  const firstKey =
    (active && columns.some((c) => c.key === active.key) ? active.key : undefined) ??
    columns.find((c) => SERIES_KEYS.includes(c.key))?.key ??
    columns[0]?.key ??
    "";
  const [key, setKey] = useState(firstKey);
  const [from, setFrom] = useState(() => String(startRow(rows, firstKey, active)));
  const [to, setTo] = useState(() => String(endRow(rows, startRow(rows, firstKey, active))));
  const [mode, setMode] = useState<FillMode>(fillModeFor(firstKey));

  const label = columns.find((c) => c.key === key)?.label ?? key;
  const fromRow = Math.floor(Number(from));
  const toRow = Math.floor(Number(to));
  const source = (rows[fromRow - 1]?.[key] ?? "").trim();
  const count = toRow - fromRow;
  const problem = !(fromRow >= 1)
    ? "Type the row to start from."
    : source === ""
      ? `Row ${fromRow} has no ${label} to start from. Type the first value there, or choose another row.`
      : !(count >= 1)
        ? "The last row must be below the first one."
        : count > MAX_ROWS
          ? `Fill at most ${MAX_ROWS} rows at a time.`
          : "";
  const values = problem === "" ? fillValues(rows, key, fromRow - 1, count, mode) : [];
  const replaced = values.filter((v, k) => {
    const own = (rows[fromRow + k]?.[key] ?? "").trim();
    return own !== "" && own !== v;
  }).length;
  const step = seriesStep(rows, key, fromRow - 1);

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (problem !== "") return;
        onFill(key, fromRow - 1, toRow - 1, mode);
        onOpenChange(false);
      }}
    >
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <WandSparkles className="size-5 text-primary" /> Magic fill
        </DialogTitle>
        <DialogDescription>
          Fill a column downwards from one row: count up to make serial numbers, or repeat the same
          value. New rows are added when the sheet is shorter.
        </DialogDescription>
      </DialogHeader>

      <label className="block text-sm">
        <span className="mb-1 block font-medium">Column</span>
        <select
          value={key}
          onChange={(e) => {
            const next = e.target.value;
            const start = startRow(rows, next, active);
            setKey(next);
            setMode(fillModeFor(next));
            setFrom(String(start));
            setTo(String(endRow(rows, start)));
          }}
          className={control}
        >
          {columns.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
        </select>
      </label>

      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Start from row</span>
          <input
            inputMode="numeric"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className={control}
          />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Fill down to row</span>
          <input
            inputMode="numeric"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className={control}
          />
        </label>
      </div>

      <div role="group" aria-label="How to fill" className="grid grid-cols-2 gap-2">
        {(["series", "copy"] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => setMode(m)}
            className={cn(
              "rounded-md border px-3 py-2 text-left text-sm",
              mode === m
                ? "border-primary bg-primary text-primary-foreground"
                : "border-input bg-card hover:bg-secondary",
            )}
          >
            <span className="block font-medium">{m === "series" ? "Count up" : "Same value"}</span>
            <span className="block text-xs opacity-80">
              {m === "series"
                ? `Serial numbers, ${step > 0 ? "+" : ""}${step} each row`
                : "Repeat the first value"}
            </span>
          </button>
        ))}
      </div>

      <p
        data-testid="fill-preview"
        className={cn(
          "rounded-md bg-secondary px-3 py-2 text-sm break-words",
          problem !== "" && "text-destructive",
        )}
      >
        {problem !== "" ? (
          problem
        ) : (
          <>
            {label} in rows {fromRow + 1}–{toRow}:{" "}
            <span className="font-mono font-medium">
              {values[0]}
              {values.length > 1 ? ` … ${values.at(-1) ?? ""}` : ""}
            </span>
            {replaced > 0 &&
              ` — replaces ${replaced} ${replaced === 1 ? "value" : "values"} already typed`}
          </>
        )}
      </p>

      <Button type="submit" className="w-full" disabled={problem !== ""}>
        <WandSparkles /> Fill {problem === "" ? `${count} ${count === 1 ? "row" : "rows"}` : ""}
      </Button>
    </form>
  );
}
