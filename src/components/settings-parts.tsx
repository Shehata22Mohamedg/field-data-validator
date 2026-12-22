// Small building blocks shared by the Field and Sieving settings.
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";
import type { AccuracySettings, RuleMode } from "@/lib/validation/engine";

export const ACCURACY_FIELDS: { key: keyof AccuracySettings; label: string; hint: string }[] = [
  {
    key: "setupWeightPct",
    label: "Weight of the file setup, %",
    hint: "The rest is the data, row by row.",
  },
  {
    key: "warningWeightPct",
    label: "Cost of a warning, % of an error",
    hint: "0 means warnings do not lower the score.",
  },
  { key: "goodFrom", label: "Good (green) from, %", hint: "Accuracy at or above this is good." },
  { key: "fairFrom", label: "Fair (amber) from, %", hint: "Below this the score is poor (red)." },
];

export const MODES: { value: RuleMode; label: string }[] = [
  { value: "default", label: "Standard" },
  { value: "error", label: "Always an error" },
  { value: "warning", label: "Only a warning" },
  { value: "off", label: "Off" },
];
export const REQ_LABEL: Record<string, string> = {
  R: "Required",
  B: "Blank",
  O: "Optional",
  C: "Copy of parent",
};
export const REQ_TONE: Record<string, string> = {
  R: "bg-primary/15",
  B: "bg-destructive/15",
  O: "bg-transparent text-muted-foreground",
  C: "bg-warning/50",
};

export const inputClass =
  "h-9 w-full rounded-md border border-input bg-card px-3 text-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring";

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="text-sm font-medium">{label}</span>
      <div className="mt-1">{children}</div>
      {hint && <span className="mt-1 block text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}

export function NumberInput({
  value,
  onChange,
  label,
}: {
  value: number;
  onChange: (n: number) => void;
  label?: string;
}) {
  return (
    <input
      type="number"
      min={0}
      step="any"
      aria-label={label}
      value={String(value)}
      onChange={(e) => {
        const n = e.target.value === "" ? 0 : Number(e.target.value);
        if (Number.isFinite(n) && n >= 0) onChange(n);
      }}
      className={cn(inputClass, "font-mono")}
    />
  );
}

export function Card({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-md border border-border bg-card p-5">
      <h2 className="text-base font-semibold">{title}</h2>
      {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}
