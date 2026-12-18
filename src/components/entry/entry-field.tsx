import { cn } from "@/lib/utils";
import { NUMERIC_KEYS, fromIsoDate, toIsoDate } from "@/lib/entry/sheet";

interface Props {
  colKey: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  choices: string[];
  /** shown while the field is empty, e.g. the value it takes from the sheet header */
  placeholder?: string;
  invalid?: boolean;
  className?: string;
  /** calendar picker for the date; off in the table, where dates are typed and pasted */
  datePicker?: boolean;
  /** row:column position in the table, for keyboard moves */
  cell?: string;
}

/** One value of the sheet: a drop-down when the column has a list, a calendar for the date, else a text box. */
export function EntryField({
  colKey,
  label,
  value,
  onChange,
  choices,
  placeholder,
  invalid,
  className,
  datePicker,
  cell,
}: Props) {
  if (choices.length > 0) {
    const options = value === "" || choices.includes(value) ? choices : [value, ...choices];
    return (
      <select
        aria-label={label}
        data-cell={cell}
        aria-invalid={invalid ?? false}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(className, value === "" && "text-muted-foreground")}
      >
        <option value="">{placeholder || "—"}</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  }
  if (datePicker && colKey === "SampleDate") {
    return (
      <input
        type="date"
        aria-label={label}
        data-cell={cell}
        aria-invalid={invalid ?? false}
        value={toIsoDate(value)}
        onChange={(e) => onChange(fromIsoDate(e.target.value))}
        className={className}
      />
    );
  }
  return (
    <input
      aria-label={label}
      data-cell={cell}
      aria-invalid={invalid ?? false}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      inputMode={NUMERIC_KEYS.includes(colKey) ? "decimal" : undefined}
      autoComplete="off"
      className={className}
    />
  );
}
