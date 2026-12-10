import { formatTrigger, type ScheduleRow } from "@agnostic/core";
import { type Column, renderTable } from "./table.js";

/** `agn schedule list`: one row per schedule; a schedule that cannot fire says why in `state`. */
export function scheduleTable(schedules: ScheduleRow[]): string[] {
  const columns: Column<ScheduleRow>[] = [
    { header: "id", value: (row) => row.id },
    { header: "bot", value: (row) => row.bot },
    { header: "trigger", value: (row) => formatTrigger(row.trigger) },
    { header: "next", value: (row) => (row.enabled ? localTimeOrDash(row.nextRunAt) : "-") },
    { header: "last", value: (row) => localTimeOrDash(row.lastRunAt) },
    { header: "state", value: state },
  ];
  return renderTable(schedules, columns);
}

/** `agn schedule add`: what was scheduled, then when it fires or what it watches. */
export function addedLines(row: ScheduleRow): string[] {
  return [`scheduled ${row.id}: ${row.bot} ${formatTrigger(row.trigger)}`, nextLine(row)];
}

/** A watch has no next time, so its line names the folder instead. */
export function nextLine(row: ScheduleRow): string {
  return row.trigger.kind === "watch"
    ? `watching: ${row.trigger.path}`
    : `next:     ${localTimeOrDash(row.nextRunAt)}`;
}

/** `agn doctor`: one line per schedule, its problem over its state. */
export function doctorScheduleLine(row: ScheduleRow): string {
  return `schedule: ${row.id} ${row.bot} ${formatTrigger(row.trigger)} ${doctorState(row)}`;
}

function doctorState(row: ScheduleRow): string {
  if (row.problem !== null) {
    return `problem: ${row.problem}`;
  }
  if (!row.enabled) {
    return "paused";
  }
  return row.trigger.kind === "watch" ? "on change" : `next ${localTimeOrDash(row.nextRunAt)}`;
}

function state(row: ScheduleRow): string {
  if (row.problem !== null) {
    return `problem: ${row.problem}`;
  }
  return row.enabled ? "on" : "paused";
}

/** The CLI's own zone; a remote CLI (B9) needs the daemon to send its zone. */
function localTimeOrDash(iso: string | null): string {
  if (iso === null) {
    return "-";
  }
  const at = new Date(iso);
  const date = [at.getFullYear(), pad(at.getMonth() + 1), pad(at.getDate())].join("-");
  return `${date} ${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}
