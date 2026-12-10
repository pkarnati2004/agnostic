import { Plus, X } from "lucide-react";
import { cn } from "../class-names";
import { Button } from "../components/button";
import { FIELD } from "../components/field-class";
import type { KeyValue } from "./connection-request";

type KeyValueRowsProps = {
  /** "Header" or "Variable": names the add button and each field for a screen reader. */
  noun: string;
  rows: KeyValue[];
  onChange: (rows: KeyValue[]) => void;
};

/** Headers or env, one key and value per line, with the one hint about `$NAME` under them. */
export function KeyValueRows({ noun, rows, onChange }: KeyValueRowsProps) {
  const set = (index: number, next: KeyValue) =>
    onChange(rows.map((row, at) => (at === index ? next : row)));
  return (
    <div className="flex flex-col gap-2">
      {rows.map((row, index) => (
        // Rows have no identity besides their place; a removed row takes its index with it.
        // biome-ignore lint/suspicious/noArrayIndexKey: see above.
        <span key={index} className="flex gap-2">
          <input
            aria-label={`${noun} ${index + 1} name`}
            value={row.key}
            placeholder="Name"
            onChange={(change) => set(index, { ...row, key: change.target.value })}
            className={cn(FIELD, "w-40 min-w-0 type-mono")}
          />
          <input
            aria-label={`${noun} ${index + 1} value`}
            value={row.value}
            placeholder="$NAME"
            autoComplete="off"
            spellCheck={false}
            onChange={(change) => set(index, { ...row, value: change.target.value })}
            className={cn(FIELD, "min-w-0 flex-1 type-mono")}
          />
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Remove ${noun.toLowerCase()} ${index + 1}`}
            onClick={() => onChange(rows.filter((_, at) => at !== index))}
          >
            <X />
          </Button>
        </span>
      ))}
      <span className="flex items-center gap-3">
        <Button variant="outline" size="sm" onClick={() => onChange([...rows, BLANK_ROW])}>
          <Plus />
          Add {noun.toLowerCase()}
        </Button>
        <span className="text-muted-foreground text-xs">A value may be a literal or $NAME</span>
      </span>
    </div>
  );
}

const BLANK_ROW: KeyValue = { key: "", value: "" };
