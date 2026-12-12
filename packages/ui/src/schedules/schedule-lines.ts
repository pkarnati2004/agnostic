import type { ScheduleRow } from "@agnostic/core";
import { formatLocalTime } from "../time/local-time";

/** The `state` column of `agn schedule list`: a problem over paused over on. */
export function scheduleState(row: ScheduleRow): { text: string; tone: "muted" | "failed" } {
  if (row.problem !== null) {
    return { text: `problem: ${row.problem}`, tone: "failed" };
  }
  return { text: row.enabled ? "on" : "paused", tone: "muted" };
}

/** A watch fires on a change and a paused row not at all, so neither has a next time. */
export function nextText(row: ScheduleRow): string {
  if (row.trigger.kind === "watch" || !row.enabled || row.nextRunAt === null) {
    return "-";
  }
  return formatLocalTime(row.nextRunAt);
}

export function lastText(row: ScheduleRow): string {
  return row.lastRunAt === null ? "-" : formatLocalTime(row.lastRunAt);
}
