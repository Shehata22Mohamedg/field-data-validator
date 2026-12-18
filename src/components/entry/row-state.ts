import type { Issue } from "@/lib/validation/engine";

/** What the checks found for one row of the entry sheet. */
export interface RowState {
  errors: number;
  warnings: number;
  /** issues by column key */
  byKey: Map<string, Issue[]>;
  /** changes whenever the issues change, so rows repaint only then */
  sig: string;
}
export const BAND_CLASS: Record<string, string> = {
  Sample: "bg-primary",
  Planned: "bg-band-planned",
  Actual: "bg-band-actual",
  Geology: "bg-band-geology",
  Notes: "bg-band-notes",
  Other: "bg-band-notes",
};
export const worst = (issues: Issue[] | undefined): "error" | "warning" | null =>
  !issues || issues.length === 0
    ? null
    : issues.some((i) => i.severity === "error")
      ? "error"
      : "warning";
