import { isClosed, type RunResultResponse, type Task } from "@agnostic/core";
import type { DaemonContext } from "./app.js";
import { DaemonError } from "./error.js";
import { readResult, readRunRecord } from "./run-files.js";

/** A finished run's result leaves the queue; a second mark writes nothing. */
export function markRead(ctx: DaemonContext, task: Task): Task {
  assertRun(task);
  if (!isClosed(task.status)) {
    throw new DaemonError(`run ${task.id} is still ${task.status}`, {
      code: "run-not-finished",
      hint: `Run agn resume ${task.id} to answer it; it leaves the queue when it ends.`,
    });
  }
  return ctx.ledger.tasks.markRead(task.id);
}

/** Read-only: a GET never marks anything read. */
export async function runResult(ctx: DaemonContext, task: Task): Promise<RunResultResponse> {
  assertRun(task);
  const [record, result] = await Promise.all([
    readRunRecord(ctx.paths, task.id),
    readResult(ctx.paths, task.id),
  ]);
  return { task, record, result };
}

function assertRun(task: Task): void {
  if (task.origin === "bot") {
    return;
  }
  throw new DaemonError(`task ${task.id} is not a bot run`, {
    code: "task-not-a-run",
    hint: `Only a bot run has a result to mark read. A task waiting for an answer leaves the queue when you answer it: agn attach ${task.id}.`,
  });
}
