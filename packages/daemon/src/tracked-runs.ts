import { type AgnosticPaths, errorMessage, type Task } from "@agnostic/core";
import type { Ledger } from "@agnostic/ledger";
import type { Logger } from "./log.js";
import { recordStopped } from "./run-files.js";
import { boundedWait } from "./tracked-wait.js";

type TrackedDeps = {
  ledger: Ledger;
  paths: AgnosticPaths;
  log: Logger;
  stop: (task: Task) => Promise<Task>;
  /** The lifecycle's close work by task id: a late stop waits there, so `drain` waits for it. */
  closing: Map<string, Promise<void>>;
};

/** Unattended runs by task id, each with the runner's work that records its exit. */
export type TrackedRuns = {
  add(taskId: string, work: Promise<void>): void;
  get(taskId: string): Promise<void> | undefined;
  has(taskId: string): boolean;
  /** Waits on the runner of a stopped run; past the bound, records the stop in its place. */
  afterStop(taskId: string, work: Promise<void>): Promise<void>;
  /** Shutdown: stops every run, and any tracked from now on, then waits on their runners. */
  stopAll(): Promise<void>;
};

export function createTrackedRuns(deps: TrackedDeps): TrackedRuns {
  const { ledger, log, closing } = deps;
  const tracked = new Map<string, Promise<void>>();
  let shuttingDown = false;

  const stopLogged = async (taskId: string): Promise<void> => {
    const task = ledger.tasks.get(taskId);
    if (task === null) {
      return;
    }
    await deps.stop(task).catch((cause: unknown) => {
      log.error("run not stopped at shutdown", { taskId, message: errorMessage(cause) });
    });
  };

  const stopLate = (taskId: string): void => {
    const stopping: Promise<void> = stopLogged(taskId).finally(() => {
      if (closing.get(taskId) === stopping) {
        closing.delete(taskId);
      }
    });
    closing.set(taskId, stopping);
  };

  return {
    add(taskId, work) {
      tracked.set(taskId, work);
      const release = (): void => {
        tracked.delete(taskId);
      };
      // The runner reports its own failures; a rejection here only ends the tracking.
      work.then(release, release);
      if (shuttingDown) {
        stopLate(taskId);
      }
    },

    get: (taskId) => tracked.get(taskId),

    has: (taskId) => tracked.has(taskId),

    async afterStop(taskId, work) {
      if (await boundedWait(work)) {
        return;
      }
      // A tool that left the group holds stdout, so the runner may never read the exit.
      log.warn("runner did not record the stop in time", { taskId });
      await recordStopped(deps.paths, taskId).catch((cause: unknown) => {
        log.warn("run record not rewritten", { taskId, message: errorMessage(cause) });
      });
      const session = ledger.tasks.get(taskId)?.session ?? null;
      if (session !== null) {
        ledger.tasks.setSession(taskId, { ...session, pid: null });
      }
    },

    async stopAll() {
      shuttingDown = true;
      const runs = [...tracked.entries()];
      await Promise.all(runs.map(([taskId]) => stopLogged(taskId)));
      await boundedWait(Promise.allSettled(runs.map(([, work]) => work)));
    },
  };
}
