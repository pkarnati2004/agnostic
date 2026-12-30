import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { newId, type Repo, type RunRecord, run, signalGroup, type Task } from "@agnostic/core";
import type { DaemonContext } from "./app.js";
import { ensureHomeRepo } from "./home-repo.js";
import { createLogger } from "./log.js";
import { sweepOrphans } from "./orphan-sweep.js";
import { writeRunFiles } from "./run-files.js";
import { createTaskLifecycle } from "./task-lifecycle.js";
import { createTestDaemon, type TestDaemon } from "./test-daemon.js";
import { idleExecutor } from "./test-idle-executor.js";

// Not part of the package's exports: the machine an orphan sweep test runs on.
export const BOT_HARNESS = fileURLToPath(
  new URL("../../../tests/fixtures/bin/bot/claude", import.meta.url),
);

export type OrphanFixture = {
  daemon: TestDaemon;
  botLog: string;
  /** A process nothing waits on, as agnd's child after a kill; its own group leader by default. */
  orphan(command: string, env: Record<string, string>, ownGroup?: boolean): Promise<number>;
  /** The row and the record an unattended run leaves when agnd dies under it. */
  runningRow(pid: number, tmuxSession?: string | null): Promise<Task>;
  /** Ends `pid` at close, for a process the test started some other way. */
  adopt(pid: number): void;
  sweep(): Promise<void>;
  record(taskId: string): Promise<RunRecord>;
  close(): Promise<void>;
};

export async function createOrphanFixture(): Promise<OrphanFixture> {
  const daemon = await createTestDaemon();
  const botLog = await mkdtemp(join(tmpdir(), "agn-orphan-"));
  const ctx = { paths: daemon.paths, ledger: daemon.ledger, log: { info: () => undefined } };
  const home = await ensureHomeRepo(ctx as unknown as DaemonContext);
  const started: number[] = [];
  return {
    daemon,
    botLog,
    orphan: async (command, env, ownGroup = true) => {
      const pid = await new Promise<number>((resolve) => {
        run(command, command === "sleep" ? ["30"] : [], {
          input: "",
          env,
          ownGroup,
          onSpawn: resolve,
        }).catch(() => undefined);
      });
      started.push(pid);
      return pid;
    },
    adopt: (pid) => {
      started.push(pid);
    },
    runningRow: (pid, tmuxSession = null) => runningRow(daemon, home, pid, tmuxSession),
    sweep: async () => {
      const log = createLogger(daemon.logFile);
      const { ledger, paths } = daemon;
      const lifecycle = createTaskLifecycle({ ledger, executor: idleExecutor(), paths, log });
      await sweepOrphans({ ledger, lifecycle, paths, log });
    },
    record: async (taskId) => {
      const text = await readFile(join(daemon.paths.runs, taskId, "run.json"), "utf8");
      return JSON.parse(text) as RunRecord;
    },
    close: async () => {
      // Whatever the sweep did: the group when it leads one, the process when it does not.
      for (const pid of started.splice(0)) {
        if (!signalGroup(pid, "SIGKILL")) {
          killQuietly(pid);
        }
      }
      await daemon.close();
      await rm(botLog, { recursive: true, force: true });
    },
  };
}

function killQuietly(pid: number): void {
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // Gone already.
  }
}

async function runningRow(
  daemon: TestDaemon,
  home: Repo,
  pid: number,
  tmuxSession: string | null,
): Promise<Task> {
  const now = new Date().toISOString();
  const task = daemon.ledger.tasks.insert({
    id: newId(),
    repoId: home.id,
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
  await writeRunFiles(daemon.paths, task.id, runningRecord(task.id, now), null);
  return daemon.ledger.tasks.start(task.id, {
    branch: null,
    baseCommit: null,
    session: {
      harness: "claude-code",
      sessionId: null,
      tmuxSession,
      tmuxSocket: null,
      launchId: null,
      pid,
      cwd: join(daemon.paths.runs, task.id),
      lastSeenAt: now,
    },
  });
}

function runningRecord(taskId: string, startedAt: string): RunRecord {
  return {
    taskId,
    bot: "daily",
    status: "running",
    needed: [],
    failure: null,
    exitCode: null,
    sessionId: null,
    startedAt,
    endedAt: null,
  };
}
