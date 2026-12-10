import {
  errorMessage,
  type QueueResponse,
  type QueueRow,
  type RunRecord,
  type Task,
} from "@agnostic/core";
import type { DaemonContext } from "./app.js";
import { readRunRecord, resultExists } from "./run-files.js";
import { taskListRow } from "./task-list-row.js";

/** `unreadable` is a run.json that does not parse: it still names a run, with nothing read from it. */
type RunFile = RunRecord | "unreadable" | null;

/**
 * What needs the user, oldest `updatedAt` first. Reconciled first, so a run whose process died
 * unseen is not listed as blocked; one read transaction, cursor first (ADR 030); the run files
 * are read after it, so the stats do not hold the database.
 */
export async function queueRows(ctx: DaemonContext): Promise<QueueResponse> {
  await ctx.lifecycle.reconcileAll();
  const snapshot = ctx.ledger.transaction(() => {
    const cursor = ctx.ledger.events.latestId();
    const active = new Set(ctx.ledger.repos.list({ status: "active" }).map((repo) => repo.id));
    const tasks = [
      ...ctx.ledger.tasks.list({ status: "waiting" }),
      ...ctx.ledger.tasks.list({ origin: "bot", status: ["done", "failed"], unread: true }),
    ].filter((task) => active.has(task.repoId));
    return { tasks, cursor };
  });
  const rows = await Promise.all(snapshot.tasks.map((task) => queueRow(ctx, task)));
  const listed = rows.filter((row): row is QueueRow => row !== null);
  listed.sort((a, b) => order(a.task.updatedAt, b.task.updatedAt) || order(a.task.id, b.task.id));
  return { rows: listed, cursor: snapshot.cursor };
}

async function queueRow(ctx: DaemonContext, task: Task): Promise<QueueRow | null> {
  // A run reopened in tmux (resume, --attach) has a handle; its run.json describes an earlier ending.
  const unattended = task.origin === "bot" && (task.session?.tmuxSession ?? null) === null;
  const record = unattended ? await runFile(ctx, task.id) : null;
  const row = await taskListRow(task);
  if (task.status === "waiting") {
    // A waiting task with no current run.json asked in its own session.
    if (record === null) {
      return { kind: "question", task: row };
    }
    return { kind: "blocked", task: row, needed: record === "unreadable" ? [] : record.needed };
  }
  // A closed bot run with no current run.json ended in a session the user sat in.
  if (record === null) {
    return null;
  }
  return {
    kind: "result",
    task: row,
    failure: record === "unreadable" ? null : record.failure,
    hasResult: await resultExists(ctx.paths, task.id),
  };
}

async function runFile(ctx: DaemonContext, taskId: string): Promise<RunFile> {
  try {
    return await readRunRecord(ctx.paths, taskId);
  } catch (cause) {
    ctx.log.warn("run.json not read", { taskId, message: errorMessage(cause) });
    return "unreadable";
  }
}

/** ISO timestamps and ids sort by code unit; `localeCompare` would apply the locale's collation. */
function order(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
