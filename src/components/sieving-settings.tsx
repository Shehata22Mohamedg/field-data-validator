// The Sieving half of Settings: the same five sections as Field data, reading and changing SievingSettings.
import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";

import { ChipEditor } from "@/components/chip-editor";
import {
  ACCURACY_FIELDS,
  Card,
  Field,
  MODES,
  NumberInput,
  REQ_LABEL,
  REQ_TONE,
  inputClass,
} from "@/components/settings-parts";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { accuracyNote, columnLetter } from "@/lib/validation/engine";
import {
  RULES,
  SIEVING_TYPES,
  reportSettingsFor,
  sievingFileExample,
  type SievingLimits,
  type SievingSettings,
} from "@/lib/sieving/engine";

const LIMIT_FIELDS: { key: keyof SievingLimits; label: string; unit: string; group: string }[] = [
  { key: "durationMin", label: "Sieving duration, minimum", unit: "min", group: "Sieving" },
  { key: "durationMax", label: "Sieving duration, maximum", unit: "min", group: "Sieving" },
  { key: "xrfWeightMin", label: "XRF weight, minimum", unit: "g", group: "Weights" },
  { key: "xrfWeightMax", label: "XRF weight, maximum", unit: "g", group: "Weights" },
  { key: "sampleWeightMin", label: "Sample weight, minimum", unit: "g", group: "Weights" },
  { key: "sampleWeightMax", label: "Sample weight, maximum", unit: "g", group: "Weights" },
  { key: "sampleIdDigits", label: "SampleID length", unit: "digits", group: "Sample" },
  {
    key: "dateSanityYears",
    label: "Date is questioned when older than",
    unit: "years",
    group: "Sample",
  },
];

const RULE_HELP: Record<keyof typeof RULES, string> = {
  fileName: "The file name follows the standard pattern.",
  sheetName: "The sheet that holds the data has the required name.",
  headers: "Column names are in the right row, spelled and ordered as in the Columns tab.",
  fileVsData: "Date, permit and geologist initials in the file name match the data inside.",
  required: "Fields that must be filled, or left blank, for the sample type.",
  format: "Whole numbers, decimals, real dates, SampleID length, no stray spaces.",
  codeList:
    "Sample type, sieved status, technician, geologist and permit are in the dropdown lists.",
  duplicates: "A SampleID is not used twice, in one sheet or across files.",
  order: "Jumps in the SampleID sequence are pointed out.",
  range: "Duration and weights are inside the limits; dates are not in the future or too old.",
  consistency: "One permit, one geologist and one date per sheet.",
  qaqc: "Blanks, standards and duplicates sit at the expected SampleID positions (when switched on).",
};

/** lists the user can edit; sample types are fixed because the required-fields table is built on them */
const LIST_KEYS = ["Technician", "Field_Geologist", "Permit", "Sieved_Status"];

interface Props {
  tab: "general" | "columns" | "lists" | "required" | "checks";
  settings: SievingSettings;
  update: (change: (draft: SievingSettings) => void) => void;
}

export function SievingSettingsTabs({ tab, settings, update }: Props) {
  const [listKey, setListKey] = useState("Technician");
  const labelOf = (key: string): string =>
    settings.columns.find((c) => c.key === key)?.label ?? key;
  const blank = "O".repeat(SIEVING_TYPES.length);

  if (tab === "general")
    return (
      <>
        <div className="grid gap-6 lg:grid-cols-2">
          <Card
            title="File name"
            description="Date first, then this title, the permit and the geologist's initials."
          >
            <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
              <Field label="Title in the file name">
                <input
                  className={inputClass}
                  value={settings.fileName.title}
                  onChange={(e) => update((d) => void (d.fileName.title = e.target.value))}
                />
              </Field>
              <Field label="Permit prefix">
                <input
                  className={cn(inputClass, "font-mono")}
                  value={settings.fileName.permitPrefix}
                  onChange={(e) => update((d) => void (d.fileName.permitPrefix = e.target.value))}
                />
              </Field>
            </div>
            <p className="mt-4 text-xs text-muted-foreground">A correct name looks like</p>
            <p
              data-testid="file-name-example"
              className="mt-1 break-all rounded bg-secondary px-3 py-2 font-mono text-sm"
            >
              {sievingFileExample(settings)}
            </p>
          </Card>
          <Card title="Sheet layout" description="Where the data sits inside each workbook.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Name of the data sheet" hint="Must match exactly.">
                <input
                  className={inputClass}
                  value={settings.sheetName}
                  onChange={(e) => update((d) => void (d.sheetName = e.target.value))}
                />
              </Field>
              <Field label="Row holding the column names">
                <NumberInput
                  value={settings.headerRow}
                  onChange={(n) => update((d) => void (d.headerRow = Math.max(1, Math.round(n))))}
                />
              </Field>
              <Field
                label="Name of the lists sheet"
                hint="Technician, geologist and permit lists found on this sheet replace the ones in Dropdown lists for that file."
              >
                <input
                  className={inputClass}
                  value={settings.lookupSheetName}
                  onChange={(e) => update((d) => void (d.lookupSheetName = e.target.value))}
                />
              </Field>
            </div>
          </Card>
        </div>

        <Card title="Limits" description="Numbers used by the range and format checks.">
          <div className="grid gap-x-8 gap-y-6 lg:grid-cols-3">
            {["Sieving", "Weights", "Sample"].map((group) => (
              <div key={group}>
                <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  {group}
                </h3>
                <div className="mt-2 divide-y divide-border">
                  {LIMIT_FIELDS.filter((f) => f.group === group).map((f) => (
                    <div
                      key={f.key}
                      className="grid grid-cols-[minmax(0,1fr)_6rem_3rem] items-center gap-2 py-2"
                    >
                      <span className="text-sm">{f.label}</span>
                      <NumberInput
                        label={f.label}
                        value={settings.limits[f.key]}
                        onChange={(n) => update((d) => void (d.limits[f.key] = n))}
                      />
                      <span className="text-xs text-muted-foreground">{f.unit}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card title="Accuracy score" description={accuracyNote(reportSettingsFor(settings))}>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {ACCURACY_FIELDS.map((f) => (
              <Field key={f.key} label={f.label} hint={f.hint}>
                <NumberInput
                  label={f.label}
                  value={settings.accuracy[f.key]}
                  onChange={(n) => update((d) => void (d.accuracy[f.key] = Math.min(100, n)))}
                />
              </Field>
            ))}
          </div>
        </Card>

        <Card
          title="QAQC positions"
          description="Positions are counted from the SampleID inside each sequence (SampleID 1007035 is position 35 of a 100-sample sequence)."
        >
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={settings.qaqc.enabled}
              onChange={(e) => update((d) => void (d.qaqc.enabled = e.target.checked))}
            />
            Check QAQC positions in sieving sheets
          </label>
          <div
            className={cn(
              "mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-4",
              !settings.qaqc.enabled && "opacity-60",
            )}
          >
            <Field label="Sequence length">
              <NumberInput
                value={settings.qaqc.cycle}
                onChange={(n) => update((d) => void (d.qaqc.cycle = Math.max(1, Math.round(n))))}
              />
            </Field>
            <Field label="Duplicate (DUP) every" hint="0 turns this off.">
              <NumberInput
                value={settings.qaqc.fdupEvery}
                onChange={(n) => update((d) => void (d.qaqc.fdupEvery = Math.round(n)))}
              />
            </Field>
            <Field label="Blank (BLK) at positions">
              <ChipEditor
                numeric
                label="Blank positions"
                placeholder="Add a position"
                items={settings.qaqc.blankPositions.map(String)}
                onChange={(items) =>
                  update((d) => void (d.qaqc.blankPositions = items.map(Number)))
                }
              />
            </Field>
            <Field label="Standard (STD) at positions">
              <ChipEditor
                numeric
                label="STD positions"
                placeholder="Add a position"
                items={settings.qaqc.stdPositions.map(String)}
                onChange={(items) => update((d) => void (d.qaqc.stdPositions = items.map(Number)))}
              />
            </Field>
          </div>
        </Card>
      </>
    );

  if (tab === "columns")
    return (
      <Card
        title="Columns, in order"
        description="The header text expected in each column. Rename a header, move it, list other spellings that are also accepted, or add extra columns of your own."
      >
        <ol className="divide-y divide-border">
          {settings.columns.map((col, i) => {
            const custom = col.key.startsWith("custom_");
            return (
              <li
                key={col.key}
                className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-start gap-3 py-2"
              >
                <span className="pt-1.5 font-mono text-sm text-muted-foreground">
                  {columnLetter(i)}
                </span>
                <div className="grid items-start gap-x-3 gap-y-1 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
                  <input
                    aria-label={`Header of column ${columnLetter(i)}`}
                    className={cn(inputClass, "h-8 font-mono")}
                    value={col.label}
                    onChange={(e) =>
                      update((d) => {
                        const c = d.columns[i];
                        if (!c) return;
                        const spellings = d.aliases[c.label];
                        if (spellings && e.target.value !== c.label) {
                          delete d.aliases[c.label];
                          d.aliases[e.target.value] = spellings;
                        }
                        c.label = e.target.value;
                      })
                    }
                  />
                  <ChipEditor
                    label={`Other accepted spellings of ${col.label}`}
                    placeholder="Also accept…"
                    items={settings.aliases[col.label] ?? []}
                    onChange={(items) => update((d) => void (d.aliases[col.label] = items))}
                  />
                </div>
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Move ${col.label} up`}
                    disabled={i === 0}
                    onClick={() =>
                      update((d) => {
                        const [moved] = d.columns.splice(i, 1);
                        if (moved) d.columns.splice(i - 1, 0, moved);
                      })
                    }
                  >
                    <ArrowUp />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Move ${col.label} down`}
                    disabled={i === settings.columns.length - 1}
                    onClick={() =>
                      update((d) => {
                        const [moved] = d.columns.splice(i, 1);
                        if (moved) d.columns.splice(i + 1, 0, moved);
                      })
                    }
                  >
                    <ArrowDown />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove ${col.label}`}
                    disabled={!custom}
                    title={custom ? undefined : "Built-in columns cannot be removed"}
                    onClick={() =>
                      update((d) => {
                        d.columns.splice(i, 1);
                        delete d.aliases[col.label];
                        delete d.requirements[col.key];
                      })
                    }
                  >
                    <Trash2 />
                  </Button>
                </div>
              </li>
            );
          })}
        </ol>
        <Button
          variant="outline"
          className="mt-4"
          onClick={() =>
            update((d) => {
              let n = 1;
              while (d.columns.some((c) => c.key === `custom_${n}`)) n++;
              d.columns.push({ key: `custom_${n}`, label: `New column ${n}` });
            })
          }
        >
          <Plus /> Add column
        </Button>
      </Card>
    );

  if (tab === "lists") {
    const active = LIST_KEYS.includes(listKey) ? listKey : "Technician";
    return (
      <div className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <nav
          aria-label="Dropdown lists"
          className="self-start rounded-md border border-border bg-card p-2"
        >
          <ul>
            {LIST_KEYS.map((key) => (
              <li key={key}>
                <button
                  type="button"
                  aria-current={active === key}
                  onClick={() => setListKey(key)}
                  className={cn(
                    "flex w-full items-center justify-between rounded px-3 py-1.5 text-left text-sm",
                    active === key ? "bg-primary text-primary-foreground" : "hover:bg-secondary",
                  )}
                >
                  <span className="truncate">{labelOf(key)}</span>
                  <span className="ml-2 font-mono text-xs opacity-75">
                    {settings.lists[key]?.length ?? 0}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <Card
          title={`${labelOf(active)} — allowed values`}
          description={
            active === "Field_Geologist"
              ? "Full names, spelled as in the sheets. The initials in the file name are taken from the first letter of each word."
              : "A value in the sheet must match one of these exactly, including capital letters."
          }
        >
          <ChipEditor
            label={`${labelOf(active)} values`}
            items={settings.lists[active] ?? []}
            onChange={(items) => update((d) => void (d.lists[active] = items))}
          />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
            <span>{settings.lists[active]?.length ?? 0} values</span>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                update((d) => void (d.lists[active] = [...(d.lists[active] ?? [])].sort()))
              }
            >
              Sort A–Z
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (tab === "required")
    return (
      <Card
        title="Required fields by sample type"
        description="For each column, choose what every sample type needs."
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="text-left text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="py-2 pr-3 font-medium">Column</th>
                {SIEVING_TYPES.map((t) => (
                  <th key={t} className="px-1 py-2 font-medium">
                    {t}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {settings.columns
                .filter((c) => c.key !== "Sample_Type")
                .map((col) => {
                  const value = settings.requirements[col.key] ?? blank;
                  return (
                    <tr key={col.key} className="border-t border-border">
                      <th scope="row" className="py-1 pr-3 text-left font-mono font-normal">
                        {col.label}
                      </th>
                      {SIEVING_TYPES.map((t, i) => {
                        const letter = value[i] === "C" ? "R" : (value[i] ?? "O");
                        return (
                          <td key={t} className="px-1 py-1">
                            <select
                              aria-label={`${col.label} for ${t}`}
                              value={letter}
                              onChange={(e) =>
                                update((d) => {
                                  const chars = (d.requirements[col.key] ?? blank).split("");
                                  chars[i] = e.target.value;
                                  d.requirements[col.key] = chars.join("");
                                })
                              }
                              className={cn(
                                "h-8 w-full rounded border border-input px-1 text-sm",
                                REQ_TONE[letter],
                              )}
                            >
                              {["R", "B", "O"].map((code) => (
                                <option key={code} value={code}>
                                  {REQ_LABEL[code]}
                                </option>
                              ))}
                            </select>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </Card>
    );

  return (
    <Card
      title="Checks"
      description={`“Standard” keeps the usual behaviour. An error costs a full point of the accuracy and a warning ${settings.accuracy.warningWeightPct}% of one. A check that is off is not run and does not count.`}
    >
      <ul className="divide-y divide-border">
        {(Object.keys(RULES) as (keyof typeof RULES)[]).map((id) => (
          <li
            key={id}
            className="grid items-center gap-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_12rem]"
          >
            <div className="min-w-0">
              <div className="font-medium">{RULES[id]}</div>
              <div className="text-sm text-muted-foreground">{RULE_HELP[id]}</div>
            </div>
            <select
              aria-label={RULES[id]}
              value={settings.rules[id] ?? "default"}
              onChange={(e) => {
                const mode = MODES.find((m) => m.value === e.target.value)?.value ?? "default";
                update((d) => void (d.rules[id] = mode));
              }}
              className={cn(
                inputClass,
                (settings.rules[id] ?? "default") === "off" && "text-muted-foreground",
              )}
            >
              {MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
    </Card>
  );
}
