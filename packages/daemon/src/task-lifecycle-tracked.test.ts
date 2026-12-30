import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { agnosticPaths, isProcessAlive, type RunRecord, run, type Task } from "@agnostic/core";
import { type Ledger, openLedger } from "@agnostic/ledger";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Logger } from "./log.js";
import { writeRunFiles } from "./run-files.js";
import { createTaskLifecycle, type TaskLifecycle } from "./task-lifecycle.js";
import { waitFor } from "./test-daemon.js";
import { idleExecutor } from "./test-idle-executor.js";
import { TRACKED_WAIT_MS } from "./tracked-wait.js";

const REPO = "r7k2m4pqrs";
const TASK = "t3n9v2wxyz";

let ledger: Ledger;
let dir: string;

beforeEach(async () => {
  ledger = openLedger(":memory:");
  dir = await mkdtemp(join(tmpdir(), "agn-tracked-"));
  const now = new Date().toISOString();
  ledger.repos.insert({
    id: REPO,
    path: dir,
    kind: "home",
    name: "home",
    addedAt: now,
    status: "active",
  });
  ledger.tasks.insert({
    id: TASK,
    repoId: REPO,
    title: "daily",
    prompt: "Run as instructed.",
    profileId: "claude-code:default:native",
    worktreePath: null,
    branch: null,
    status: "queued",
    origin: "bot",
    baseCommit: null,
    compareId: null,
    bot: "daily",
    startedBy: null,
    createdAt: now,
    updatedAt: now,
  });
});

afterEach(async () => {
  ledger.close();
  await rm(dir, { recursive: true, force: true });
});

const quiet: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  close: () => undefined,
};

function runningRecord(): RunRecord {
  const at = new Date().toISOString();
  return {
    taskId: TASK,
    bot: "daily",
    status: "running",
    needed: [],
    failure: null,
    exitCode: null,
    sessionId: null,
    startedAt: at,
    endedAt: null,
  };
}

function newLifecycle(afterClose?: (task: Task) => Promise<void>): TaskLifecycle {
  const deps = { ledger, executor: idleExecutor(), paths: agnosticPaths(dir), log: quiet };
  return createTaskLifecycle(afterClose === undefined ? deps : { ...deps, afterClose });
}

function started(pid: number): Task {
  return ledger.tasks.start(TASK, {
    branch: null,
    baseCommit: null,
    session: {
      harness: "claude-code",
      sessionId: null,
      tmuxSession: null,
      tmuxSocket: null,
      launchId: null,
      pid,
      cwd: dir,
      lastSeenAt: new Date().toISOString(),
    },
  });
}

describe("stop on an unattended run the daemon is waiting on", () => {
  it("ends the process group, then runs the close work with the session id the runner recorded", async () => {
    const scanned: (string | null)[] = [];
    const lifecycle = newLifecycle(async (task) => {
      scanned.push(task.session?.sessionId ?? null);
    });
    const spawned: { task: Task | null } = { task: null };
    const exit = run("sleep", ["30"], {
      ownGroup: true,
      onSpawn: (pid) => {
        spawned.task = started(pid);
      },
    });
    const running = spawned.task;
    if (running === null) {
      throw new Error("the process did not start");
    }
    // The runner's part: the exit is read, and the session id it printed is written to the row.
    const work = exit.then(
      () => undefined,
      () => {
        const current = ledger.tasks.get(TASK);
        if (current?.session) {
          ledger.tasks.setSession(TASK, { ...current.session, pid: null, sessionId: "s-after" });
        }
      },
    );
    lifecycle.track(TASK, work);

    const stopped = await lifecycle.stop(running);
    expect(stopped.status).toBe("stopped");
    await lifecycle.settled(TASK);
    expect(scanned).toEqual(["s-after"]);
    expect(ledger.tasks.get(TASK)?.session?.sessionId).toBe("s-after");
    await waitFor("the process to be gone", () => !isProcessAlive(running.session?.pid ?? 0));
  });
});

describe("a tracked run", () => {
  it("is left to its runner by reconcile, though its pid has gone", async () => {
    const lifecycle = newLifecycle();
    // A pid that exits at once: reconcile would call it stopped if the task were not tracked.
    let pid = 0;
    await run("sh", ["-c", "exit 0"], { onSpawn: (spawned) => (pid = spawned) });
    const running = started(pid);
    let release = (): void => undefined;
    lifecycle.track(TASK, new Promise<void>((resolve) => (release = resolve)));
    expect((await lifecycle.reconcile(running)).status).toBe("running");
    release();
    await waitFor("the tracking to end", async () => {
      return (await lifecycle.reconcile(running)).status === "stopped";
    });
  });

  it("keeps the status a stop wrote when the runner finishes after it", async () => {
    const lifecycle = newLifecycle();
    const running = started(process.pid);
    ledger.tasks.setStatus(TASK, "stopped");
    expect((await lifecycle.finish(running, "done")).status).toBe("stopped");
    expect(ledger.tasks.get(TASK)?.status).toBe("stopped");
  });

  it("runs the close work after stop when the runner rejects", async () => {
    const scanned: string[] = [];
    const lifecycle = newLifecycle(async (task) => {
      scanned.push(task.status);
    });
    const running = started(2 ** 22 - 7);
    lifecycle.track(TASK, Promise.reject(new Error("the runner failed")));
    await lifecycle.stop(running);
    await lifecycle.settled(TASK);
    expect(scanned).toEqual(["stopped"]);
  });
});

describe("stopTracked", () => {
  it("ends every tracked group and waits for its runner before it returns", async () => {
    const lifecycle = newLifecycle();
    const spawned: { task: Task | null } = { task: null };
    let recorded = false;
    const work = run("sleep", ["30"], {
      ownGroup: true,
      onSpawn: (pid) => {
        spawned.task = started(pid);
      },
    }).then(
      () => undefined,
      () => {
        recorded = true;
      },
    );
    lifecycle.track(TASK, work);
    await lifecycle.stopTracked();
    expect(recorded).toBe(true);
    expect(ledger.tasks.get(TASK)?.status).toBe("stopped");
    expect(isProcessAlive(spawned.task?.session?.pid ?? 0)).toBe(false);
  });
});

describe("shutdown's wait", () => {
  it("stops a run tracked after stopTracked began, and drain waits for the stop", async () => {
    const lifecycle = newLifecycle();
    await lifecycle.stopTracked();
    const spawned: { task: Task | null } = { task: null };
    const work = run("sleep", ["30"], {
      ownGroup: true,
      onSpawn: (pid) => {
        spawned.task = started(pid);
      },
    }).then(
      () => undefined,
      () => undefined,
    );
    lifecycle.track(TASK, work);
    await lifecycle.drain();
    expect(ledger.tasks.get(TASK)?.status).toBe("stopped");
    await waitFor("the process to be gone", () => !isProcessAlive(spawned.task?.session?.pid ?? 0));
  });

  it("records the stop itself once the runner has had its time, if it never settles", async () => {
    const scanned: string[] = [];
    const lifecycle = newLifecycle(async (task) => {
      scanned.push(task.status);
    });
    // A pid nothing runs, so the stop signals nobody and only the runner is left to wait on.
    const running = started(2 ** 22 - 7);
    await writeRunFiles(agnosticPaths(dir), TASK, runningRecord(), null);
    lifecycle.track(TASK, new Promise<void>(() => undefined));
    vi.useFakeTimers();
    try {
      await lifecycle.stop(running);
      await vi.advanceTimersByTimeAsync(TRACKED_WAIT_MS - 1);
      expect(scanned).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      await lifecycle.drain();
      expect(scanned).toEqual(["stopped"]);
      const record = JSON.parse(await readFile(join(dir, "runs", TASK, "run.json"), "utf8"));
      expect(record).toMatchObject({ status: "stopped", failure: null });
      expect(record.endedAt).not.toBeNull();
      expect(ledger.tasks.get(TASK)?.session?.pid).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not wait out TRACKED_WAIT_MS when the runner settles at once", async () => {
    const scanned: string[] = [];
    const lifecycle = newLifecycle(async (task) => {
      scanned.push(task.status);
    });
    const running = started(2 ** 22 - 7);
    lifecycle.track(TASK, Promise.resolve());
    vi.useFakeTimers();
    try {
      // Called in the same turn as track, so the runner is still tracked as the stop reads it.
      const stopping = lifecycle.stop(running);
      await vi.advanceTimersByTimeAsync(0);
      await stopping;
      await vi.advanceTimersByTimeAsync(0);
      expect(scanned).toEqual(["stopped"]);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
