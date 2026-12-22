import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, Download, Plus, RotateCcw, Trash2, Upload } from "lucide-react";

import { AppHeader } from "@/components/app-header";
import { SettingsSignIn, useSettingsAuth } from "@/components/settings-auth";
import { ChipEditor } from "@/components/chip-editor";
import { SievingSettingsTabs } from "@/components/sieving-settings";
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
import { useValidation } from "@/components/validation-store";
import { cn } from "@/lib/utils";
import {
  DEFAULT_SETTINGS,
  RULES,
  TYPES,
  accuracyNote,
  columnLetter,
  fileNameExample,
  normalizeSettings,
  type Limits,
} from "@/lib/validation/engine";
import { SIEVING_SETTINGS, normalizeSievingSettings } from "@/lib/sieving/engine";
import { downloadBlob } from "@/lib/validation/excel";
import { parsePermitCsv } from "@/lib/validation/permit-borders";

const TABS = [
  { id: "general", label: "General & limits" },
  { id: "columns", label: "Columns" },
  { id: "lists", label: "Dropdown lists" },
  { id: "required", label: "Required fields" },
  { id: "checks", label: "Checks" },
  { id: "borders", label: "Permit borders" },
] as const;
type TabId = (typeof TABS)[number]["id"];

export const Route = createFileRoute("/settings")({
  validateSearch: (search: Record<string, unknown>): { tab?: TabId; sheet?: "sieving" } => {
    const tab = TABS.find((t) => t.id === search["tab"])?.id;
    return {
      ...(tab && tab !== "general" ? { tab } : {}),
      ...(search["sheet"] === "sieving" ? { sheet: "sieving" as const } : {}),
    };
  },
  head: () => ({
    meta: [
      { title: "Settings — Field Data Validator" },
      {
        name: "description",
        content:
          "Customize every validation rule: file name, columns, dropdown lists, required fields and limits.",
      },
      { property: "og:title", content: "Settings — Field Data Validator" },
      {
        property: "og:description",
        content:
          "Customize every validation rule: file name, columns, dropdown lists, required fields and limits.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SettingsPage,
});

const LIMIT_FIELDS: { key: keyof Limits; label: string; unit: string; group: string }[] = [
  { key: "maxDistance", label: "Planned vs actual: error at", unit: "m", group: "Coordinates" },
  {
    key: "warnDistance",
    label: "Planned vs actual: warning above",
    unit: "m",
    group: "Coordinates",
  },
  {
    key: "eastingDigits",
    label: "Easting (X) digits before the decimal",
    unit: "digits",
    group: "Coordinates",
  },
  {
    key: "northingDigits",
    label: "Northing (Y) digits before the decimal",
    unit: "digits",
    group: "Coordinates",
  },
  {
    key: "spacingTolerance",
    label: "Planned point spacing tolerance",
    unit: "m",
    group: "Coordinates",
  },
  { key: "zMin", label: "Elevation (Z), minimum", unit: "m", group: "Coordinates" },
  { key: "zMax", label: "Elevation (Z), maximum", unit: "m", group: "Coordinates" },
  { key: "depthMin", label: "Sample depth, minimum", unit: "cm", group: "Sample" },
  { key: "depthMax", label: "Sample depth, maximum", unit: "cm", group: "Sample" },
  { key: "weightMin", label: "Sample weight, minimum", unit: "kg", group: "Sample" },
  { key: "weightMax", label: "Sample weight, maximum", unit: "kg", group: "Sample" },
  {
    key: "fdupWeightTolerancePct",
    label: "Field duplicate weight vs parent",
    unit: "± %",
    group: "Sample",
  },
  { key: "sampleIdDigits", label: "SampleID length", unit: "digits", group: "Sample" },
  { key: "thickMin", label: "Regolith thickness, minimum", unit: "cm", group: "Regolith" },
  { key: "thickMax", label: "Regolith thickness, maximum", unit: "cm", group: "Regolith" },
  { key: "thickStep", label: "Regolith thickness step (0 = any)", unit: "cm", group: "Regolith" },
];

const RULE_HELP: Record<keyof typeof RULES, string> = {
  fileName: "The file name follows the standard pattern.",
  sheetName: "The sheet that holds the data has the required name.",
  fileVsData: "Date, permit and geologist in the file name match the data inside.",
  headers: "Column names are in the right row, spelled and ordered as in the Columns tab.",
  distance: "Actual position is close enough to the planned point.",
  permitBorders:
    "Planned and actual positions are inside the row's permit polygon. Missing borders or a different datum/zone give a warning.",
  required: "Fields that must be filled for the sample type.",
  mustBeBlank: "Fields that must stay empty for the sample type.",
  format: "Whole numbers, decimals, real dates, traverse and SampleID patterns, coordinate digits.",
  codeList: "Values are in the dropdown lists, with exact spelling and case.",
  consistency:
    "Same programme, datum, priority and permit; SiteID = Traverse_Num-Point; campaign = traverse prefix.",
  duplicates: "SampleID, SiteID, Point, Field Sequence, GPS point and Num are not reused.",
  order:
    "Field Sequence, GPS point and date do not go backwards along a traverse; Num counts up one by one.",
  fdup: "A field duplicate carries the same data as its parent sample.",
  qaqc: "Blanks, standards and field duplicates sit at the expected SampleID positions.",
  range:
    "Depth, weight, regolith thickness and elevation are inside the limits; dates are not in the future.",
  gaps: "Jumps in the SampleID sequence are pointed out.",
  spaces: "No leading or trailing spaces in a cell.",
  spacing: "Planned points are evenly spaced along the traverse.",
};
function SettingsPage() {
  const search = Route.useSearch();
  const forSieving = search.sheet === "sieving";
  const tabs = TABS.filter((t) => !forSieving || t.id !== "borders");
  const tab = tabs.find((t) => t.id === search.tab)?.id ?? "general";
  const navigate = Route.useNavigate();
  const {
    settings,
    setSettings,
    update,
    isDefault,
    sieving,
    setSieving,
    updateSieving,
    isSievingDefault,
    sharedStatus,
    sharedError,
    retrySharedSettings,
  } = useValidation();
  const importRef = useRef<HTMLInputElement>(null);
  const bordersRef = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const { canEdit: unlocked } = useSettingsAuth();
  const [listKey, setListKey] = useState("Lithology");

  const labelOf = (key: string): string =>
    settings.columns.find((c) => c.key === key)?.label ?? key;
  const listKeys = settings.columns
    .map((c) => c.key)
    .filter((k) => k !== "SampleType" && k in settings.lists);
  const withoutList = settings.columns
    .map((c) => c.key)
    .filter((k) => k !== "SampleType" && k !== "Num" && !(k in settings.lists));
  const activeList = listKeys.includes(listKey) ? listKey : (listKeys[0] ?? "");

  function exportFile() {
    const blob = new Blob([JSON.stringify({ ...settings, sieving }, null, 1)], {
      type: "application/json",
    });
    downloadBlob(blob, "validation_settings.json");
    setNotice({
      ok: true,
      text: "Settings file downloaded. Put it in the folder with the daily files for the Python scripts.",
    });
  }

  async function importFile(list: FileList | null) {
    const file = list?.[0];
    if (!file || !unlocked) return;
    try {
      const raw: unknown = JSON.parse(await file.text());
      setSettings(normalizeSettings(raw));
      setSieving(
        normalizeSievingSettings(
          typeof raw === "object" && raw !== null && "sieving" in raw ? raw.sieving : null,
        ),
      );
      setNotice({ ok: true, text: `Loaded settings from ${file.name}.` });
    } catch {
      setNotice({ ok: false, text: `${file.name} is not a valid settings file.` });
    }
    if (importRef.current) importRef.current.value = "";
  }

  return (
    <div className="min-h-screen">
      <AppHeader>
        <Button variant="secondary" disabled={!unlocked} onClick={() => importRef.current?.click()}>
          <Upload /> Load settings file
        </Button>
        <Button variant="secondary" onClick={exportFile}>
          <Download /> Download settings file
        </Button>
        <input
          ref={importRef}
          type="file"
          accept=".json,application/json"
          className="sr-only"
          disabled={!unlocked}
          aria-label="Choose a settings file"
          onChange={(e) => void importFile(e.target.files)}
        />
      </AppHeader>

      <main className="mx-auto max-w-[1500px] px-6 py-8">
        <SettingsSignIn />
        <p role="status" className="mb-4 text-sm text-muted-foreground">
          {sharedStatus === "saving"
            ? "Saving shared settings…"
            : sharedStatus === "saved"
              ? "Shared settings saved."
              : sharedStatus === "loading"
                ? "Loading shared settings…"
                : sharedStatus === "ready"
                  ? "Shared settings are up to date."
                  : sharedError}
          {(sharedStatus === "error" || sharedStatus === "offline") && (
            <Button variant="outline" size="sm" className="ml-3" onClick={retrySharedSettings}>
              Try sharing again
            </Button>
          )}
        </p>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-3xl text-sm text-muted-foreground">
            Approved editors’ changes save automatically and are shared with other devices. Offline
            validation uses the last settings saved on this device. Download the settings file to
            transfer both sets to the Python scripts.
          </p>
          <Button
            variant="outline"
            disabled={(forSieving ? isSievingDefault : isDefault) || !unlocked}
            onClick={() => {
              if (forSieving) setSieving(SIEVING_SETTINGS);
              else setSettings(DEFAULT_SETTINGS);
              setNotice({
                ok: true,
                text: `${forSieving ? "Sieving" : "Field data"} settings are back to the defaults.`,
              });
            }}
          >
            <RotateCcw /> Reset {forSieving ? "sieving" : "field data"} to defaults
          </Button>
        </div>
        {notice && (
          <p
            role="status"
            className={cn("mt-3 text-sm", notice.ok ? "text-success" : "text-destructive")}
          >
            {notice.text}
          </p>
        )}

        <div
          role="radiogroup"
          aria-label="Settings for"
          className="mt-6 inline-flex rounded-md border border-border bg-card p-1"
        >
          {(
            [
              { sheet: undefined, label: "Field data capture", changed: !isDefault },
              { sheet: "sieving", label: "Sieving tracking", changed: !isSievingDefault },
            ] as const
          ).map((o) => (
            <button
              key={o.label}
              type="button"
              role="radio"
              aria-checked={forSieving === (o.sheet === "sieving")}
              onClick={() =>
                void navigate({
                  to: ".",
                  search: {
                    ...(o.sheet ? { sheet: o.sheet } : {}),
                    ...(tab !== "general" && tab !== "borders" ? { tab } : {}),
                  },
                })
              }
              className={cn(
                "rounded px-4 py-1.5 text-sm font-medium",
                forSieving === (o.sheet === "sieving")
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {o.label}
              {o.changed && <span className="ml-2 text-xs font-normal opacity-80">changed</span>}
            </button>
          ))}
        </div>

        <div
          role="tablist"
          aria-label="Settings sections"
          className="mt-4 flex flex-wrap gap-1 border-b border-border"
        >
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              type="button"
              aria-selected={tab === t.id}
              onClick={() =>
                void navigate({
                  to: ".",
                  search: {
                    ...(forSieving ? { sheet: "sieving" as const } : {}),
                    ...(t.id === "general" ? {} : { tab: t.id }),
                  },
                })
              }
              className={cn(
                "-mb-px border-b-2 px-4 py-2 text-sm font-medium",
                tab === t.id
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        <fieldset disabled={!unlocked} className="mt-6 min-w-0 space-y-6">
          {forSieving && tab !== "borders" && (
            <SievingSettingsTabs tab={tab} settings={sieving} update={updateSieving} />
          )}
          {!forSieving && tab === "general" && (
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
                        onChange={(e) =>
                          update((d) => void (d.fileName.permitPrefix = e.target.value))
                        }
                      />
                    </Field>
                  </div>
                  <p className="mt-4 text-xs text-muted-foreground">A correct name looks like</p>
                  <p
                    data-testid="file-name-example"
                    className="mt-1 break-all rounded bg-secondary px-3 py-2 font-mono text-sm"
                  >
                    {fileNameExample(settings)}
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
                        onChange={(n) =>
                          update((d) => void (d.headerRow = Math.max(1, Math.round(n))))
                        }
                      />
                    </Field>
                  </div>
                </Card>
              </div>

              <Card
                title="Limits"
                description="Numbers used by the distance, range and format checks."
              >
                <div className="grid gap-x-8 gap-y-6 lg:grid-cols-3">
                  {["Coordinates", "Sample", "Regolith"].map((group) => (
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

              <Card title="Accuracy score" description={accuracyNote(settings)}>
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
                <p className="mt-4 text-sm text-muted-foreground">
                  Only cells that were filled in, or that the sample type requires, are counted, so
                  empty optional columns do not push the score up. Totals and the per-geologist
                  scores pool every check and every cell; they are not an average of percentages.
                </p>
              </Card>

              <Card
                title="QAQC positions"
                description="Positions are counted from the SampleID inside each sequence (SampleID 1007035 is position 35 of a 100-sample sequence)."
              >
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                  <Field label="Sequence length">
                    <NumberInput
                      value={settings.qaqc.cycle}
                      onChange={(n) =>
                        update((d) => void (d.qaqc.cycle = Math.max(1, Math.round(n))))
                      }
                    />
                  </Field>
                  <Field label="Field duplicate every" hint="0 turns this off.">
                    <NumberInput
                      value={settings.qaqc.fdupEvery}
                      onChange={(n) => update((d) => void (d.qaqc.fdupEvery = Math.round(n)))}
                    />
                  </Field>
                  <Field label="Blank at positions">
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
                      onChange={(items) =>
                        update((d) => void (d.qaqc.stdPositions = items.map(Number)))
                      }
                    />
                  </Field>
                </div>
              </Card>
            </>
          )}

          {!forSieving && tab === "columns" && (
            <Card
              title="Columns, in order"
              description="The header text expected in each column. Rename a header, move it, or add extra columns of your own; the checks follow the column wherever it goes."
            >
              <ol className="divide-y divide-border">
                {settings.columns.map((col, i) => {
                  const custom = col.key.startsWith("custom_");
                  return (
                    <li
                      key={col.key}
                      className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-3 py-1.5"
                    >
                      <span className="font-mono text-sm text-muted-foreground">
                        {columnLetter(i)}
                      </span>
                      <div className="grid items-center gap-x-3 sm:grid-cols-[minmax(0,20rem)_1fr]">
                        <input
                          aria-label={`Header of column ${columnLetter(i)}`}
                          className={cn(inputClass, "h-8 font-mono")}
                          value={col.label}
                          onChange={(e) =>
                            update((d) => void ((d.columns[i] ?? col).label = e.target.value))
                          }
                        />
                        <span className="text-xs text-muted-foreground">
                          {custom
                            ? "Extra column — only its header is checked"
                            : col.label !== col.key
                              ? `Checked as ${col.key}`
                              : ""}
                        </span>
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
                              delete d.lists[col.key];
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
          )}

          {!forSieving && tab === "lists" && (
            <div className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
              <nav
                aria-label="Dropdown lists"
                className="self-start rounded-md border border-border bg-card p-2"
              >
                <ul>
                  {listKeys.map((key) => {
                    const count = settings.lists[key]?.length ?? 0;
                    return (
                      <li key={key}>
                        <button
                          type="button"
                          aria-current={activeList === key}
                          onClick={() => setListKey(key)}
                          className={cn(
                            "flex w-full items-center justify-between rounded px-3 py-1.5 text-left text-sm",
                            activeList === key
                              ? "bg-primary text-primary-foreground"
                              : "hover:bg-secondary",
                          )}
                        >
                          <span className="truncate">{labelOf(key)}</span>
                          <span className="ml-2 font-mono text-xs opacity-75">
                            {count === 0 ? "any" : count}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {withoutList.length > 0 && (
                  <select
                    aria-label="Add a list for another column"
                    className={cn(inputClass, "mt-2")}
                    value=""
                    onChange={(e) => {
                      const key = e.target.value;
                      if (key === "") return;
                      update((d) => void (d.lists[key] = []));
                      setListKey(key);
                    }}
                  >
                    <option value="">+ Add a list for another column…</option>
                    {withoutList.map((key) => (
                      <option key={key} value={key}>
                        {labelOf(key)}
                      </option>
                    ))}
                  </select>
                )}
              </nav>
              {activeList !== "" && (
                <Card
                  title={`${labelOf(activeList)} — allowed values`}
                  description="A value in the sheet must match one of these exactly, including capital letters. Leave the list empty to accept any value."
                >
                  <ChipEditor
                    label={`${labelOf(activeList)} values`}
                    items={settings.lists[activeList] ?? []}
                    onChange={(items) => update((d) => void (d.lists[activeList] = items))}
                  />
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
                    <span>{settings.lists[activeList]?.length ?? 0} values</span>
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          update(
                            (d) =>
                              void (d.lists[activeList] = [...(d.lists[activeList] ?? [])].sort()),
                          )
                        }
                      >
                        Sort A–Z
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => update((d) => void (d.lists[activeList] = []))}
                      >
                        Clear list
                      </Button>
                    </div>
                  </div>
                </Card>
              )}
            </div>
          )}

          {!forSieving && tab === "required" && (
            <Card
              title="Required fields by sample type"
              description="For each column, choose what every sample type needs. “Copy of parent” is for field duplicates: required, and equal to the parent sample."
            >
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-sm">
                  <thead className="text-left text-xs uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Column</th>
                      {TYPES.map((t) => (
                        <th key={t} className="px-1 py-2 font-medium">
                          {t}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {settings.columns
                      .filter((c) => c.key !== "SampleType")
                      .map((col) => {
                        const value = settings.requirements[col.key] ?? "OOOOOO";
                        return (
                          <tr key={col.key} className="border-t border-border">
                            <th scope="row" className="py-1 pr-3 text-left font-mono font-normal">
                              {col.label}
                            </th>
                            {TYPES.map((t, i) => {
                              const letter = value[i] ?? "O";
                              return (
                                <td key={t} className="px-1 py-1">
                                  <select
                                    aria-label={`${col.label} for ${t}`}
                                    value={letter}
                                    onChange={(e) =>
                                      update((d) => {
                                        const chars = (d.requirements[col.key] ?? "OOOOOO").split(
                                          "",
                                        );
                                        chars[i] = e.target.value;
                                        d.requirements[col.key] = chars.join("");
                                      })
                                    }
                                    className={cn(
                                      "h-8 w-full rounded border border-input px-1 text-sm",
                                      REQ_TONE[letter],
                                    )}
                                  >
                                    {(t === "Fdup" ? ["R", "C", "B", "O"] : ["R", "B", "O"]).map(
                                      (code) => (
                                        <option key={code} value={code}>
                                          {REQ_LABEL[code]}
                                        </option>
                                      ),
                                    )}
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
          )}

          {!forSieving && tab === "borders" && (
            <Card
              title="Permit borders"
              description="Check planned and actual metre coordinates against the permit corners, in corner-number order. Points on the border are included. No coordinate conversion is performed."
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="Border datum / UTM zone"
                  hint="Your supplied corners use WGS84 / UTM 29N; sheet Datum_Zone must match."
                >
                  <input
                    aria-label="Border datum / UTM zone"
                    className={inputClass}
                    value={settings.permitBorders.datumZone}
                    onChange={(e) =>
                      update((d) => void (d.permitBorders.datumZone = e.target.value.trim()))
                    }
                  />
                </Field>
                <Field label="Border tolerance, m" hint="0 means no allowance outside the border.">
                  <NumberInput
                    label="Border tolerance, m"
                    value={settings.permitBorders.toleranceMeters}
                    onChange={(n) => update((d) => void (d.permitBorders.toleranceMeters = n))}
                  />
                </Field>
              </div>
              <Button
                className="mt-4"
                variant="secondary"
                onClick={() => bordersRef.current?.click()}
              >
                <Upload /> Import permit corners CSV
              </Button>
              <input
                ref={bordersRef}
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                aria-label="Choose permit corners CSV"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    const polygons = parsePermitCsv(await file.text());
                    update((d) => void (d.permitBorders.polygons = polygons));
                    setNotice({
                      ok: true,
                      text: `Loaded ${Object.keys(polygons).length} permit borders from ${file.name}. Download settings to keep them and use them with Python.`,
                    });
                  } catch (error) {
                    setNotice({
                      ok: false,
                      text: error instanceof Error ? error.message : "Invalid permit corners CSV.",
                    });
                  }
                  if (bordersRef.current) bordersRef.current.value = "";
                }}
              />
              <p className="mt-3 text-sm text-muted-foreground">
                CSV columns: permit, corner, easting_m, northing_m. Import replaces the full border
                list. Download settings to keep changes.
              </p>
              <div className="mt-4 space-y-2">
                {Object.entries(settings.permitBorders.polygons).map(([permit, points]) => (
                  <details key={permit} className="rounded border border-border p-3">
                    <summary className="cursor-pointer font-medium">
                      PR{permit} · {points.length} corners
                    </summary>
                    <div className="mt-3 flex justify-end">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          update((d) => {
                            delete d.permitBorders.polygons[permit];
                          })
                        }
                      >
                        <Trash2 /> Remove PR{permit}
                      </Button>
                    </div>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      {points.map((point, i) => (
                        <div
                          key={i}
                          className="grid grid-cols-[2rem_minmax(0,1fr)_minmax(0,1fr)] items-center gap-2"
                        >
                          <span className="text-sm">{i + 1}</span>
                          {([0, 1] as const).map((axis) => (
                            <input
                              key={axis}
                              type="number"
                              step="any"
                              className={inputClass}
                              aria-label={`PR${permit} corner ${i + 1} ${axis === 0 ? "easting" : "northing"}`}
                              value={point[axis]}
                              onChange={(e) => {
                                const value = Number(e.target.value);
                                if (e.target.value !== "" && Number.isFinite(value))
                                  update((d) => {
                                    const p = d.permitBorders.polygons[permit]?.[i];
                                    if (p) p[axis] = value;
                                  });
                              }}
                            />
                          ))}
                        </div>
                      ))}
                    </div>
                  </details>
                ))}
              </div>
            </Card>
          )}

          {!forSieving && tab === "checks" && (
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
                        const mode =
                          MODES.find((m) => m.value === e.target.value)?.value ?? "default";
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
          )}
        </fieldset>
      </main>
    </div>
  );
}
