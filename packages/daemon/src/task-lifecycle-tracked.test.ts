import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isProcessAlive, run, type Task } from "@agnostic/core";
import { type Ledger, openLedger } from "@agnostic/ledger";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Logger } from "./log.js";
import { createTaskLifecycle } from "./task-lifecycle.js";
import { waitFor } from "./test-daemon.js";
import { idleExecutor } from "./test-idle-executor.js";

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
    const lifecycle = createTaskLifecycle({
      ledger,
      executor: idleExecutor(),
      log: quiet,
      afterClose: async (task) => {
        scanned.push(task.session?.sessionId ?? null);
      },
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
    const lifecycle = createTaskLifecycle({ ledger, executor: idleExecutor(), log: quiet });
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
    const lifecycle = createTaskLifecycle({ ledger, executor: idleExecutor(), log: quiet });
    const running = started(process.pid);
    ledger.tasks.setStatus(TASK, "stopped");
    expect((await lifecycle.finish(running, "done")).status).toBe("stopped");
    expect(ledger.tasks.get(TASK)?.status).toBe("stopped");
  });

  it("runs the close work after stop when the runner rejects", async () => {
    const scanned: string[] = [];
    const lifecycle = createTaskLifecycle({
      ledger,
      executor: idleExecutor(),
      log: quiet,
      afterClose: async (task) => {
        scanned.push(task.status);
      },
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
    const lifecycle = createTaskLifecycle({ ledger, executor: idleExecutor(), log: quiet });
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
