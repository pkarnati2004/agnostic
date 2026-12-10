import type { RunRecord, RunResultResponse, TaskListRow } from "@agnostic/core";
import { taskRow } from "../changes/changes-fixture";

/** A bot run that never had a terminal: no worktree, no session, started by `daily`. */
export function botRun(over: Partial<TaskListRow> = {}): TaskListRow {
  return taskRow({
    id: "run1",
    title: "daily",
    origin: "bot",
    bot: "daily",
    worktreePath: null,
    worktreePresent: false,
    branch: null,
    createdAt: "2026-12-10T08:00:00.000Z",
    updatedAt: "2026-12-10T08:05:00.000Z",
    ...over,
  });
}

export function runRecord(over: Partial<RunRecord> = {}): RunRecord {
  return {
    taskId: "run1",
    bot: "daily",
    status: "done",
    needed: [],
    failure: null,
    exitCode: 0,
    sessionId: "sess-1",
    startedAt: "2026-12-10T08:00:00.000Z",
    endedAt: "2026-12-10T08:05:00.000Z",
    ...over,
  };
}

/** `GET /tasks/:id/result` as the daemon answers it; the task's fields beyond the row do not matter here. */
export function runAnswer(
  task: TaskListRow,
  record: RunRecord | null,
  result: string | null,
): RunResultResponse {
  return { task, record, result };
}
