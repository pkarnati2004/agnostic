import {
  type ExecutorProvider,
  errorMessage,
  isClosed,
  isDirectory,
  isLive,
  isProcessAlive,
  LIVE_STATUSES,
  type Repo,
  type SessionEvent,
  sessionHandle,
  type Task,
  type TaskStatus,
} from "@agnostic/core";
import type { Ledger } from "@agnostic/ledger";
import { endGroup, endProcess } from "./end-process.js";
import type { Logger } from "./log.js";
import { syncTaskNote } from "./task-note-sync.js";

/** How long shutdown waits for the runners of the runs it stopped to record them. */
const TRACKED_WAIT_MS = 10_000;

type LifecycleDeps = {
  ledger: Ledger;
  executor: ExecutorProvider;
  log: Logger;
  /**
   * Runs once a task has reached a terminal status and its harness is gone: the usage scan and
   * the test command at close both need the worktree and the last transcript line to be final.
   * It runs in the background, because it can take tens of seconds (ADR 021); `settled` waits.
   */
  afterClose?: (task: Task) => Promise<void>;
};

export type TaskLifecycle = {
  /** The executor's one event kind, from the tmux pane-died hook or the scan at start. */
  onExited(event: SessionEvent): void;
  stop(task: Task): Promise<Task>;
  /**
   * An unattended run the daemon is waiting on itself: until `work` settles, reconcile leaves the
   * task to the runner, which records the exit through `finish` moments after the pid has gone.
   */
  track(taskId: string, work: Promise<void>): void;
  /** The runner's exit status: written, with the close work, unless the task is already closed. */
  finish(task: Task, to: TaskStatus): Promise<Task>;
  reconcile(task: Task): Promise<Task>;
  reconcileAll(): Promise<void>;
  /** Resolves when the close work for a task is done, at once when there is none in flight. */
  settled(taskId: string): Promise<void>;
  /** Waits for every close still running, so nothing writes through a ledger that has closed. */
  drain(): Promise<void>;
  /**
   * Daemon shutdown, before `drain`: an unattended run leads its own process group, so it would
   * outlive agnd. Each is stopped, and its runner is given a bounded wait to write `run.json`.
   */
  stopTracked(): Promise<void>;
  /** Runs once at start; see `failQueued` below for why a queued row there is nobody's. */
  failQueued(): Promise<void>;
};

/**
 * ADR 014: exit code 0 is done, any other code failed, a signal or a vanished server stopped, and
 * a terminal status never changes again. Liveness is reconciled on demand - at start, before a
 * task is read, and before the folder guard - rather than by a poll (ADR 013).
 */
export function createTaskLifecycle(deps: LifecycleDeps): TaskLifecycle {
  const { ledger, executor, log } = deps;
  const closing = new Map<string, Promise<void>>();
  /** Unattended runs by task id, each with the runner's work that records its exit. */
  const tracked = new Map<string, Promise<void>>();

  const reread = (task: Task): Task => ledger.tasks.get(task.id) ?? task;

  /**
   * The status transition is what the caller asked for and it is already written; the usage scan
   * and the outcome row that follow it can take tens of seconds on a large transcript tree, and
   * nothing waits on them but `settled`. The transition stands whatever they do. `after` holds the
   * work back until a runner has written what it learned from the exit, the session id included,
   * and the row is read again then.
   */
  const close = (task: Task, after?: Promise<void>): void => {
    const { afterClose } = deps;
    if (afterClose === undefined) {
      return;
    }
    // A runner that rejected has logged why; the close work still runs on the row as it stands.
    const again = (): Task => reread(task);
    const ready = after === undefined ? Promise.resolve(task) : after.then(again, again);
    const work: Promise<void> = ready
      .then(afterClose)
      .catch((cause: unknown) => {
        log.error("outcome not recorded", { taskId: task.id, message: errorMessage(cause) });
      })
      .finally(() => {
        if (closing.get(task.id) === work) {
          closing.delete(task.id);
        }
      });
    closing.set(task.id, work);
  };

  const settle = async (task: Task, to: TaskStatus, defer = false): Promise<Task> => {
    if (!isLive(task.status)) {
      return task;
    }
    const updated = ledger.tasks.setStatus(task.id, to);
    if (!isClosed(to)) {
      return updated;
    }
    const repo = ledger.repos.get(task.repoId);
    if (repo !== null) {
      await syncTaskNote(repo.path, updated, log);
    }
    // `stop` defers: the harness is still in the worktree until the executor has killed it.
    if (!defer) {
      close(updated);
    }
    return updated;
  };

  /** Recorded in the ledger, so a verdict can tell a worktree agn removed from one deleted by hand. */
  const release = async (task: Task, repo: Repo): Promise<void> => {
    if (
      task.worktreePath === null ||
      repo.kind === "folder" ||
      !(await isDirectory(task.worktreePath))
    ) {
      return;
    }
    await executor.clean({ task, repo, deleteBranch: false });
    ledger.tasks.clean(task.id, false);
  };

  const reconcile = async (task: Task): Promise<Task> => {
    if (!isLive(task.status) || tracked.has(task.id)) {
      return task;
    }
    const handle = sessionHandle(task);
    if (handle !== null) {
      // "exited" is a session whose real exit code is still on its way from the watcher; settling
      // it here as stopped would overwrite done or failed with a guess.
      return (await executor.sessionState(handle)) === "gone" ? settle(task, "stopped") : task;
    }
    // A session adopted from outside tmux has no pane to ask about, so the pid is the liveness.
    const pid = task.session?.pid ?? null;
    if (pid === null) {
      return task;
    }
    return isProcessAlive(pid) ? task : settle(task, "stopped");
  };

  const stop = async (task: Task): Promise<Task> => {
    if (!isLive(task.status)) {
      return task;
    }
    // Stopped is written first, so the exit event that follows finds a terminal task and no
    // second transition is recorded.
    const stopped = await settle(task, "stopped", true);
    const handle = sessionHandle(task);
    const session = task.session;
    const runner = tracked.get(task.id);
    if (handle !== null) {
      await executor.stop(handle);
    } else if (runner !== undefined && session?.pid != null) {
      // An unattended run leads its own process group, so its tool processes end with it.
      await endGroup(session.pid);
    } else if (session?.pid != null) {
      // An adopted session has no pane of agn's to kill, so stop ends the recorded process.
      const end = await endProcess(session.pid, session.harness);
      if (end === "not-the-harness") {
        log.warn("adopted process not signalled: its pid is running another program now", {
          taskId: task.id,
        });
      }
    }
    close(stopped, runner);
    return stopped;
  };

  return {
    onExited(event) {
      // The executor emits from a file watcher; it has no caller to hand a rejection back to.
      recordExit(ledger, settle, event).catch((cause: unknown) => {
        log.error("exit not recorded", { taskId: event.taskId, message: errorMessage(cause) });
      });
    },

    stop,

    track(taskId, work) {
      tracked.set(taskId, work);
      const release = (): void => {
        tracked.delete(taskId);
      };
      // The runner reports its own failures; a rejection here only ends the tracking.
      work.then(release, release);
    },

    // A Stop hook may have moved the row to waiting already; the runner's status stands.
    finish: (task, to) => settle(reread(task), to),

    reconcile,

    settled: (taskId) => closing.get(taskId) ?? Promise.resolve(),

    drain: async () => {
      // A close that starts another one is not a case here, but a loop costs one comparison.
      while (closing.size > 0) {
        await Promise.all([...closing.values()]);
      }
    },

    async stopTracked() {
      const runs = [...tracked.entries()];
      await Promise.all(
        runs.map(async ([taskId]) => {
          const task = ledger.tasks.get(taskId);
          if (task === null) {
            return;
          }
          await stop(task).catch((cause: unknown) => {
            log.error("run not stopped at shutdown", { taskId, message: errorMessage(cause) });
          });
        }),
      );
      let timer: NodeJS.Timeout | undefined;
      const limit = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, TRACKED_WAIT_MS);
      });
      await Promise.race([Promise.allSettled(runs.map(([, work]) => work)), limit]);
      clearTimeout(timer);
    },

    /**
     * A queued row exists only inside the call that is launching it, so one found at start belongs
     * to a daemon that died mid-launch: nothing will ever start it, and the worktree it reserved
     * is nobody's. The branch stays, the way `agn clean` leaves it.
     *
     * The ledger is per AGNOSTIC_HOME, so the sweep can only ever see this daemon's queued rows,
     * never a sibling's. The worktree is removed with force because no agent ever ran in it: the
     * setup command's output is the only thing lost, and running the command again reproduces it.
     */
    async failQueued() {
      for (const task of ledger.tasks.list({ status: ["queued"] })) {
        log.warn("queued task failed: the daemon launching it did not finish", { taskId: task.id });
        const failed = ledger.tasks.setStatus(task.id, "failed");
        const repo = ledger.repos.get(task.repoId);
        if (repo === null) {
          continue;
        }
        await syncTaskNote(repo.path, failed, log);
        await release(failed, repo).catch((cause: unknown) => {
          log.error("worktree not removed", { taskId: task.id, message: errorMessage(cause) });
        });
      }
    },

    async reconcileAll() {
      for (const task of ledger.tasks.list({ status: LIVE_STATUSES })) {
        await reconcile(task).catch((cause: unknown) => {
          log.error("liveness not checked", { taskId: task.id, message: errorMessage(cause) });
        });
      }
    },
  };
}

async function recordExit(
  ledger: Ledger,
  settle: (task: Task, to: TaskStatus) => Promise<Task>,
  event: SessionEvent,
): Promise<void> {
  const task = ledger.tasks.get(event.taskId);
  // The session name carries the task id, so a file left by some other tool is not ours to read.
  if (task === null || task.session?.tmuxSession !== event.tmuxSession) {
    return;
  }
  // A resume takes the session name back, so an exit from the launch before it is not this one's.
  if (event.launchId !== null && task.session.launchId !== event.launchId) {
    return;
  }
  await settle(task, statusFor(event.exitCode));
}

function statusFor(exitCode: number | null): TaskStatus {
  if (exitCode === null) {
    return "stopped";
  }
  return exitCode === 0 ? "done" : "failed";
}
