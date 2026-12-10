import { z } from "zod";
import { BotNameSchema } from "./bot-file.js";
import { IdSchema } from "./id.js";

export const WeekdaySchema = z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]);
export type Weekday = z.infer<typeof WeekdaySchema>;

const HOUR_MS = 60 * 60_000;

/** `HH:MM`, 00:00 to 23:59: the schema and `agn schedule add --daily` both test against it. */
export const DAILY_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
/** The bounds of an `every` interval, shared by the schema and the CLI flag parser. */
export const EVERY_MIN_MS = 60_000;
export const EVERY_MAX_MS = 24 * HOUR_MS;

/** All seven is every day; a repeated day would print twice and count twice. */
export function hasRepeatedDay(days: readonly Weekday[]): boolean {
  return new Set(days).size !== days.length;
}

export const TriggerSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("daily"),
    time: z.string().regex(DAILY_TIME_PATTERN, "expected HH:MM"),
    weekdays: z
      .array(WeekdaySchema)
      .min(1)
      .max(7)
      .refine((days) => !hasRepeatedDay(days), "a weekday is listed twice"),
  }),
  z.strictObject({
    kind: z.literal("every"),
    everyMs: z.number().int().min(EVERY_MIN_MS).max(EVERY_MAX_MS),
  }),
  // gapMs >= quietMs is checked by the daemon, where the error names the flag.
  z.strictObject({
    kind: z.literal("watch"),
    path: z.string().min(1),
    quietMs: z.number().int().min(1_000),
    gapMs: z.number().int().min(1_000),
  }),
]);
export type Trigger = z.infer<typeof TriggerSchema>;

export const ScheduleSchema = z.strictObject({
  id: IdSchema,
  bot: BotNameSchema,
  trigger: TriggerSchema,
  enabled: z.boolean(),
  catchUp: z.boolean(),
  repoId: IdSchema.nullable(),
  prompt: z.string().min(1).nullable(),
  lastRunAt: z.iso.datetime().nullable(),
  lastTaskId: IdSchema.nullable(),
  nextRunAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Schedule = z.infer<typeof ScheduleSchema>;

export const FireViaSchema = z.enum(["timer", "watch", "run-now", "catch-up"]);
export type FireVia = z.infer<typeof FireViaSchema>;

export const SkipReasonSchema = z.enum(["run-open", "bot-missing", "bot-invalid", "refused"]);
export type SkipReason = z.infer<typeof SkipReasonSchema>;

export const DEFAULT_QUIET_MS = 30_000;
export const DEFAULT_GAP_MS = 5 * 60_000;

/** The one writer of a trigger's text: the CLI, `agn doctor` and the workspace all print this. */
export function formatTrigger(trigger: Trigger): string {
  switch (trigger.kind) {
    case "daily": {
      if (trigger.weekdays.length === WeekdaySchema.options.length) {
        return `daily ${trigger.time}`;
      }
      const days = WeekdaySchema.options.filter((day) => trigger.weekdays.includes(day));
      return `daily ${trigger.time} ${days.join(",")}`;
    }
    case "every":
      return `every ${formatInterval(trigger.everyMs)}`;
    case "watch":
      return `watch ${trigger.path}`;
  }
}

function formatInterval(ms: number): string {
  if (ms % HOUR_MS === 0) {
    return `${ms / HOUR_MS}h`;
  }
  if (ms % 60_000 === 0) {
    return `${ms / 60_000}m`;
  }
  return `${ms / 1_000}s`;
}
