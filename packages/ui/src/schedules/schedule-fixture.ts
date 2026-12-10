import type { ScheduleRow } from "@agnostic/core";

/** An enabled `every 1h` schedule of `daily` that has not run yet. */
export function scheduleRow(over: Partial<ScheduleRow> = {}): ScheduleRow {
  return {
    id: "sch1",
    bot: "daily",
    trigger: { kind: "every", everyMs: 3_600_000 },
    enabled: true,
    catchUp: false,
    repoId: null,
    prompt: null,
    lastRunAt: null,
    lastTaskId: null,
    nextRunAt: "2026-12-10T13:00:00.000Z",
    createdAt: "2026-12-10T12:00:00.000Z",
    updatedAt: "2026-12-10T12:00:00.000Z",
    problem: null,
    ...over,
  };
}
