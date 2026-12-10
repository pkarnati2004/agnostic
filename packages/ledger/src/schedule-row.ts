import { type Schedule, ScheduleSchema } from "@agnostic/core";
import { rowInvalid } from "./error.js";

/** The schedules table as SQLite hands it back. */
export type ScheduleTableRow = {
  id: string;
  bot: string;
  trigger_json: string;
  enabled: number;
  catch_up: number;
  repo_id: string | null;
  prompt: string | null;
  last_run_at: string | null;
  last_task_id: string | null;
  next_run_at: string | null;
  created_at: string;
  updated_at: string;
};

export const INSERT_SCHEDULE = `INSERT INTO schedules (id, bot, trigger_json, enabled, catch_up,
    repo_id, prompt, last_run_at, last_task_id, next_run_at, created_at, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

export function insertValues(schedule: Schedule): (string | number | null)[] {
  return [
    schedule.id,
    schedule.bot,
    JSON.stringify(schedule.trigger),
    schedule.enabled ? 1 : 0,
    schedule.catchUp ? 1 : 0,
    schedule.repoId,
    schedule.prompt,
    schedule.lastRunAt,
    schedule.lastTaskId,
    schedule.nextRunAt,
    schedule.createdAt,
    schedule.updatedAt,
  ];
}

export function filterSql(filter: { bot?: string; enabled?: boolean }): {
  where: string;
  values: (string | number)[];
} {
  const clauses: string[] = [];
  const values: (string | number)[] = [];
  if (filter.bot !== undefined) {
    clauses.push("bot = ?");
    values.push(filter.bot);
  }
  if (filter.enabled !== undefined) {
    clauses.push("enabled = ?");
    values.push(filter.enabled ? 1 : 0);
  }
  return { where: clauses.length === 0 ? "" : ` WHERE ${clauses.join(" AND ")}`, values };
}

// The trigger is parsed through its zod schema here, as a task's session_json is in task-row.ts.
export function toSchedule(row: ScheduleTableRow): Schedule {
  let trigger: unknown;
  try {
    trigger = JSON.parse(row.trigger_json);
  } catch (cause) {
    throw rowInvalid("schedules", cause, "trigger_json");
  }
  const parsed = ScheduleSchema.safeParse({
    id: row.id,
    bot: row.bot,
    trigger,
    enabled: row.enabled === 1,
    catchUp: row.catch_up === 1,
    repoId: row.repo_id,
    prompt: row.prompt,
    lastRunAt: row.last_run_at,
    lastTaskId: row.last_task_id,
    nextRunAt: row.next_run_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
  if (!parsed.success) {
    throw rowInvalid("schedules", parsed.error);
  }
  return parsed.data;
}
