import { z } from "zod";
import { BotNameSchema } from "./bot-file.js";
import { IdSchema } from "./id.js";
import { type Schedule, TriggerSchema } from "./schedule.js";
import type { Task } from "./task.js";

/** `problem` names why the next fire cannot start: a missing or invalid bot, no memory folder, a missing watch path. */
export type ScheduleRow = Schedule & { problem: string | null };

export type SchedulesResponse = { schedules: ScheduleRow[] };

export type ScheduleResponse = { schedule: ScheduleRow };

export const AddScheduleRequestSchema = z.strictObject({
  bot: BotNameSchema,
  trigger: TriggerSchema,
  catchUp: z.boolean().optional(),
  repo: IdSchema.optional(),
  prompt: z.string().min(1).optional(),
});
export type AddScheduleRequest = z.infer<typeof AddScheduleRequestSchema>;

/** A schedule run is always unattended, so there is never a terminal to attach to. */
export type RunScheduleResponse = { schedule: ScheduleRow; task: Task; attach: null };
