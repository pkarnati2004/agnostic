import { DEFAULT_GAP_MS, DEFAULT_QUIET_MS, WEEKDAYS } from "@agnostic/core/browser";
import type { ReactNode } from "react";
import { cn } from "../class-names";
import { FIELD } from "../components/field-class";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../components/select";
import type { ScheduleForm } from "./schedule-request";

type FieldsProps = { form: ScheduleForm; onChange: (form: ScheduleForm) => void };

const KIND_LABELS: Record<ScheduleForm["kind"], string> = {
  daily: "Daily",
  every: "Every",
  watch: "Watch a folder",
};

// Blank Quiet and Gap fields take the grammar's defaults, so the placeholders show them.
const QUIET_PLACEHOLDER = `${DEFAULT_QUIET_MS / 1_000}s`;
const GAP_PLACEHOLDER = `${DEFAULT_GAP_MS / 60_000}m`;

/** The three triggers `agn schedule add` takes, as a radio and the fields of the one picked. */
export function ScheduleTriggerFields({ form, onChange }: FieldsProps) {
  return (
    <>
      <fieldset className="flex gap-5 text-sm">
        <legend className="sr-only">Trigger</legend>
        {(["daily", "every", "watch"] as const).map((kind) => (
          <label key={kind} className="flex items-center gap-2">
            <input
              type="radio"
              name="schedule-kind"
              checked={form.kind === kind}
              onChange={() => onChange({ ...form, kind })}
              className="size-4 accent-primary"
            />
            {KIND_LABELS[kind]}
          </label>
        ))}
      </fieldset>
      {form.kind === "daily" && <DailyFields form={form} onChange={onChange} />}
      {form.kind === "every" && <EveryFields form={form} onChange={onChange} />}
      {form.kind === "watch" && <WatchFields form={form} onChange={onChange} />}
    </>
  );
}

function DailyFields({ form, onChange }: FieldsProps) {
  const toggle = (day: (typeof WEEKDAYS)[number], on: boolean) =>
    onChange({
      ...form,
      weekdays: on ? [...form.weekdays, day] : form.weekdays.filter((one) => one !== day),
    });
  return (
    <>
      <ScheduleField id="schedule-time" label="Time">
        <input
          id="schedule-time"
          value={form.time}
          placeholder="08:30"
          onChange={(change) => onChange({ ...form, time: change.target.value })}
          className={cn(FIELD, "w-28 type-mono")}
        />
      </ScheduleField>
      <fieldset className="flex flex-wrap gap-4 text-sm">
        <legend className="sr-only">Weekdays</legend>
        {WEEKDAYS.map((day) => (
          <label key={day} className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={form.weekdays.includes(day)}
              onChange={(change) => toggle(day, change.target.checked)}
              className="size-4 accent-primary"
            />
            {day[0]?.toUpperCase()}
            {day.slice(1)}
          </label>
        ))}
      </fieldset>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={form.catchUp}
          onChange={(change) => onChange({ ...form, catchUp: change.target.checked })}
          className="size-4 accent-primary"
        />
        Catch up a missed run when agnd starts
      </label>
    </>
  );
}

function EveryFields({ form, onChange }: FieldsProps) {
  return (
    <ScheduleField id="schedule-every" label="Every">
      <span className="flex items-center gap-2">
        <input
          id="schedule-every"
          inputMode="numeric"
          value={form.every}
          placeholder="1"
          onChange={(change) => onChange({ ...form, every: change.target.value })}
          className={cn(FIELD, "w-24 type-mono")}
        />
        <Select
          value={form.everyUnit}
          onValueChange={(unit) => onChange({ ...form, everyUnit: unit === "m" ? "m" : "h" })}
        >
          <SelectTrigger aria-label="Unit" className="w-32">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="m">minutes</SelectItem>
            <SelectItem value="h">hours</SelectItem>
          </SelectContent>
        </Select>
      </span>
    </ScheduleField>
  );
}

function WatchFields({ form, onChange }: FieldsProps) {
  return (
    <>
      <ScheduleField id="schedule-watch" label="Folder">
        <input
          id="schedule-watch"
          value={form.watch}
          placeholder="/Users/me/inbox"
          spellCheck={false}
          onChange={(change) => onChange({ ...form, watch: change.target.value })}
          className={cn(FIELD, "type-mono")}
        />
      </ScheduleField>
      <span className="flex gap-4">
        <ScheduleField id="schedule-quiet" label="Quiet">
          <input
            id="schedule-quiet"
            value={form.quiet}
            placeholder={QUIET_PLACEHOLDER}
            onChange={(change) => onChange({ ...form, quiet: change.target.value })}
            className={cn(FIELD, "w-24 type-mono")}
          />
        </ScheduleField>
        <ScheduleField id="schedule-gap" label="Gap">
          <input
            id="schedule-gap"
            value={form.gap}
            placeholder={GAP_PLACEHOLDER}
            onChange={(change) => onChange({ ...form, gap: change.target.value })}
            className={cn(FIELD, "w-24 type-mono")}
          />
        </ScheduleField>
      </span>
    </>
  );
}

export function ScheduleField(props: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 text-sm">
      <label htmlFor={props.id}>{props.label}</label>
      {props.children}
    </div>
  );
}
