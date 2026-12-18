import { useState } from "react";
import { X } from "lucide-react";

import { cn } from "@/lib/utils";

interface Props {
  label: string;
  items: string[];
  onChange: (items: string[]) => void;
  placeholder?: string;
  numeric?: boolean;
  className?: string;
}

/** A list of values shown as removable chips. Type or paste several values separated by commas or new lines. */
export function ChipEditor({ label, items, onChange, placeholder, numeric, className }: Props) {
  const [draft, setDraft] = useState("");

  function commit(text: string) {
    const added = text
      .split(/[,;\n\t]+/)
      .map((s) => s.trim())
      .filter((s) => s !== "" && (!numeric || /^\d+$/.test(s)));
    if (added.length > 0) onChange([...items, ...added.filter((a, i) => !items.includes(a) && added.indexOf(a) === i)]);
    setDraft("");
  }

  return (
    <div className={cn("rounded-md border border-input bg-card p-2", className)}>
      <ul className="flex flex-wrap gap-1.5" aria-label={label}>
        {items.map((item) => (
          <li
            key={item}
            className="flex items-center gap-1 rounded bg-secondary py-0.5 pr-1 pl-2 font-mono text-sm text-secondary-foreground"
          >
            {item}
            <button
              type="button"
              aria-label={`Remove ${item}`}
              onClick={() => onChange(items.filter((x) => x !== item))}
              className="rounded p-0.5 text-muted-foreground hover:bg-destructive hover:text-destructive-foreground"
            >
              <X className="size-3" />
            </button>
          </li>
        ))}
        <li className="min-w-40 flex-1">
          <input
            aria-label={`Add to ${label}`}
            value={draft}
            inputMode={numeric ? "numeric" : "text"}
            placeholder={placeholder ?? "Type a value and press Enter — or paste a whole list"}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === ",") {
                e.preventDefault();
                commit(draft);
              } else if (e.key === "Backspace" && draft === "" && items.length > 0) {
                onChange(items.slice(0, -1));
              }
            }}
            onPaste={(e) => {
              const text = e.clipboardData.getData("text");
              if (/[,;\n\t]/.test(text)) {
                e.preventDefault();
                commit(text);
              }
            }}
            onBlur={() => draft.trim() !== "" && commit(draft)}
            className="w-full bg-transparent px-1 py-0.5 text-sm outline-hidden placeholder:text-muted-foreground"
          />
        </li>
      </ul>
    </div>
  );
}
