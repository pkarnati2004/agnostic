import type { RunRecord } from "./bot-api.js";
import type { TaskListRow } from "./daemon-api.js";
import type { Task } from "./task.js";

/**
 * `question`: a task waiting for an answer in its own session. `blocked`: an unattended bot run
 * that ended waiting on a tool it was refused. `result`: a finished bot run nobody has read.
 */
export type QueueKind = "question" | "blocked" | "result";

export type QueueRow =
  | { kind: "question"; task: TaskListRow }
  | { kind: "blocked"; task: TaskListRow; needed: string[] }
  | { kind: "result"; task: TaskListRow; failure: RunRecord["failure"]; hasResult: boolean };

/** Oldest `task.updatedAt` first; `cursor` is the snapshot cursor the task list carries (ADR 030). */
export type QueueResponse = { rows: QueueRow[]; cursor: number };

/** The run directory as the daemon reads it; `record` null when there is no run.json (an --attach run). */
export type RunResultResponse = { task: Task; record: RunRecord | null; result: string | null };
