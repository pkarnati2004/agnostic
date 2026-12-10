import { z } from "zod";
import { BotNameSchema } from "./bot-file.js";
import { IdSchema } from "./id.js";
import {
  DAILY_TIME_PATTERN,
  EVERY_MAX_MS,
  EVERY_MIN_MS,
  hasRepeatedDay,
  type Trigger,
  WEEKDAYS,
} from "./schedule-trigger.js";

export const WeekdaySchema = z.enum(WEEKDAYS);

export const TriggerSchema: z.ZodType<Trigger> = z.discriminatedUnion("kind", [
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
