import { mkdir, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  type ExecutorProvider,
  newId,
  type Repo,
  type ResumeTaskResponse,
  type Task,
  type TaskStatus,
} from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DaemonContext } from "./app.js";
import { ensureHomeRepo } from "./home-repo.js";
import { createLogger } from "./log.js";
import { createTaskLifecycle } from "./task-lifecycle.js";
import { createTestDaemon, type TestDaemon } from "./test-daemon.js";
import { idleExecutor } from "./test-idle-executor.js";

let daemon: TestDaemon;
let home: Repo;

beforeEach(async () => {
  daemon = await createTestDaemon({ tmux: true });
  const log = { info: () => undefined };
  const ctx = { paths: daemon.paths, ledger: daemon.ledger, log } as unknown as DaemonContext;
  home = await ensureHomeRepo(ctx);
});

afterEach(() => daemon.close());

function botRun(status: TaskStatus): Task {
  const now = new Date().toISOString();
  return daemon.ledger.tasks.insert({
    id: newId(),
    repoId: home.id,
    title: "daily",
    prompt: "Run as instructed.",
    profileId: "claude-code:default:native",
    worktreePath: null,
    branch: null,
    status,
    origin: "bot",
    baseCommit: null,
    compareId: null,
    bot: "daily",
    startedBy: null,
    createdAt: now,
    updatedAt: now,
  });
}

describe("a home run through the lifecycle", () => {
  it("resumes a queued run in its own run directory, beside another live run", async () => {
    // A folder repo would refuse this resume with the other run still live; home runs are
    // concurrent, so the folder guard is skipped.
    botRun("running");
    const queued = botRun("queued");
    const response = await daemon.request(`/tasks/${queued.id}/resume`, { method: "POST" });
    expect(response.status).toBe(200);
    const resumed = ((await response.json()) as ResumeTaskResponse).task;
    const runDir = join(daemon.paths.runs, queued.id);
    expect(resumed.session?.cwd).toBe(runDir);
    expect(resumed.worktreePath).toBeNull();
    expect((await stat(runDir)).isDirectory()).toBe(true);
  });

  it("resumes a run failed at start fresh in its run directory, not the runs root", async () => {
    // A daemon that died mid-launch: failQueued leaves no session, no worktree and no directory.
    const failed = botRun("failed");
    const response = await daemon.request(`/tasks/${failed.id}/resume`, { method: "POST" });
    expect(response.status).toBe(200);
    const resumed = (await response.json()) as ResumeTaskResponse;
    expect(resumed.via).toBe("fresh");
    expect(resumed.task.session?.cwd).toBe(join(daemon.paths.runs, failed.id));
  });

  it("leaves the run directory when a queued run is failed at start", async () => {
    const queued = botRun("queued");
    const runDir = join(daemon.paths.runs, queued.id);
    await mkdir(runDir, { recursive: true });
    const cleaned: string[] = [];
    const executor: ExecutorProvider = {
      ...idleExecutor(),
      clean: (input) => {
        cleaned.push(input.task.id);
        return Promise.resolve();
      },
    };
    const lifecycle = createTaskLifecycle({
      ledger: daemon.ledger,
      executor,
      paths: daemon.paths,
      log: createLogger(daemon.logFile),
    });
    await lifecycle.failQueued();
    expect(daemon.ledger.tasks.get(queued.id)?.status).toBe("failed");
    expect(cleaned).toEqual([]);
    expect((await stat(runDir)).isDirectory()).toBe(true);
  });
});
