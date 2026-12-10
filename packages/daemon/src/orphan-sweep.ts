import {
  type AgnosticPaths,
  errorMessage,
  isLive,
  type Task,
  type TaskSession,
} from "@agnostic/core";
import type { Ledger } from "@agnostic/ledger";
import { endProcess } from "./end-process.js";
import type { Logger } from "./log.js";
import { recordStopped } from "./run-files.js";
import type { TaskLifecycle } from "./task-lifecycle.js";

type SweepDeps = {
  ledger: Ledger;
  lifecycle: Pick<TaskLifecycle, "finish" | "isTracked">;
  paths: AgnosticPaths;
  log: Logger;
};

type Orphan = { task: Task; session: TaskSession; pid: number };

/** A detached unattended run outlives a daemon killed outright, with nobody to read or end it. */
export async function sweepOrphans(deps: SweepDeps): Promise<void> {
  const orphans = deps.ledger.tasks.list().flatMap((task) => orphanOf(deps.lifecycle, task));
  // At once, so groups that each take the grace period to end do not hold start up in a queue.
  await Promise.all(
    orphans.map((orphan) =>
      endOrphan(deps, orphan).catch((cause: unknown) => {
        deps.log.error("orphaned run not stopped", {
          taskId: orphan.task.id,
          message: errorMessage(cause),
        });
      }),
    ),
  );
}

/**
 * An unattended run with a pid that this daemon is not tracking: open, or closed by a stop whose
 * runner never read the exit. An `--attach` run has a tmux session, so it is never one.
 */
function orphanOf(lifecycle: Pick<TaskLifecycle, "isTracked">, task: Task): Orphan[] {
  const session = task.session ?? null;
  if (task.origin !== "bot" || session === null || session.tmuxSession !== null) {
    return [];
  }
  if (session.pid === null || lifecycle.isTracked(task.id)) {
    return [];
  }
  return [{ task, session, pid: session.pid }];
}

async function endOrphan(deps: SweepDeps, { task, session, pid }: Orphan): Promise<void> {
  const end = await endProcess(pid, session.harness, { group: true });
  deps.log.warn("unattended run stopped: the daemon running it exited", { taskId: task.id, end });
  deps.ledger.tasks.setSession(task.id, { ...session, pid: null });
  // The record first, as the runner does, so a reader that sees the status finds it written.
  await recordStopped(deps.paths, task.id).catch((cause: unknown) => {
    deps.log.warn("run record not rewritten", { taskId: task.id, message: errorMessage(cause) });
  });
  if (isLive(task.status)) {
    await deps.lifecycle.finish(task, "stopped");
  }
}
