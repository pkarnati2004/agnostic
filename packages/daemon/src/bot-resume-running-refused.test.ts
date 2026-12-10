import {
  type ApiErrorBody,
  type AskCommitResponse,
  isProcessAlive,
  type ResumeTaskResponse,
  run,
  signalGroup,
  type Task,
} from "@agnostic/core";
import { afterEach, describe, expect, it } from "vitest";
import { assertNotRunningUnattended } from "./task-session.js";
import { type BotFixture, createBotDaemon } from "./test-bot.js";

let fx: BotFixture;
const spawned: number[] = [];

afterEach(async () => {
  for (const pid of spawned.splice(0)) {
    signalGroup(pid, "SIGKILL");
  }
  await fx.close();
});

const DAILY = "---\nprofile: claude-code\n---\nRead the inbox.\n";

/** A run that ended waiting, given `pid` and `status` as a row the daemon has not reconciled. */
async function unreconciled(pid: number, status: Task["status"]): Promise<Task> {
  fx = await createBotDaemon();
  await fx.writeBot("daily", DAILY);
  const task = await fx.settled(
    (await fx.started("daily", { prompt: "need permission" })).id,
    "waiting",
  );
  const { ledger } = fx.daemon;
  ledger.tasks.setSession(task.id, { ...(task.session ?? fail()), pid });
  return ledger.tasks.setStatus(task.id, status);
}

function fail(): never {
  throw new Error("the run recorded no session");
}

async function sleeper(): Promise<number> {
  const pid = await new Promise<number>((resolve) => {
    run("sleep", ["30"], { ownGroup: true, onSpawn: resolve }).catch(() => undefined);
  });
  spawned.push(pid);
  return pid;
}

async function deadPid(): Promise<number> {
  let pid = 0;
  await run("sh", ["-c", "exit 0"], { onSpawn: (started) => (pid = started) });
  return pid;
}

describe("agn resume on an unattended run that is still running", () => {
  it("is refused, and neither a second harness starts nor the first one ends", async () => {
    fx = await createBotDaemon({ env: { BOT_SLEEP: "30" } });
    await fx.writeBot("daily", DAILY);
    const task = await fx.started("daily");
    const unattended = task.session?.pid ?? 0;
    expect(task.session?.tmuxSession).toBeNull();

    const response = await fx.daemon.request(`/tasks/${task.id}/resume`, { method: "POST" });
    expect(response.status).toBe(409);
    const { error } = (await response.json()) as ApiErrorBody;
    expect(error.code).toBe("task-running-unattended");
    expect(error.message).toBe(`task ${task.id} is running unattended`);
    expect(error.hint).toBe(
      `Run \`agn stop ${task.id}\` first, or wait for it to end \`waiting\`.`,
    );

    expect(fx.daemon.ledger.tasks.get(task.id)?.session?.tmuxSession).toBeNull();
    const launch = fx.daemon.launch;
    // tmux exits non-zero when no server is running on the socket: no session either way.
    const listed = await run(
      "tmux",
      ["-L", launch?.socketName ?? "", "list-sessions", "-F", "#{session_name}"],
      { env: launch?.env ?? {}, inheritEnv: false },
    ).catch(() => ({ stdout: "" }));
    expect(listed.stdout).not.toContain(`agn-${task.id}`);
    expect(isProcessAlive(unattended)).toBe(true);
  });

  it("is refused for a waiting row whose harness is still alive", async () => {
    const task = await unreconciled(await sleeper(), "waiting");
    const response = await fx.daemon.request(`/tasks/${task.id}/resume`, { method: "POST" });
    expect(response.status).toBe(409);
    expect(((await response.json()) as ApiErrorBody).error.code).toBe("task-running-unattended");
  });

  it("resumes a running row whose harness has died, once reconcile has settled it", async () => {
    const task = await unreconciled(await deadPid(), "running");
    expect(() => assertNotRunningUnattended(task, false)).not.toThrow();
    const response = await fx.daemon.request(`/tasks/${task.id}/resume`, { method: "POST" });
    expect(response.status).toBe(200);
    expect(((await response.json()) as ResumeTaskResponse).task.status).toBe("running");
  });
});

describe("asking an unattended run for a commit while it runs", () => {
  it("is refused 409 as running unattended", async () => {
    fx = await createBotDaemon({ env: { BOT_SLEEP: "30" } });
    await fx.writeBot("daily", DAILY);
    const repo = await fx.daemon.addRepo();
    const task = await fx.started("daily", { repo: repo.id });

    const response = await fx.daemon.request(`/tasks/${task.id}/commit`, { method: "POST" });
    expect(response.status).toBe(409);
    expect(((await response.json()) as ApiErrorBody).error.code).toBe("task-running-unattended");
    expect(fx.daemon.ledger.tasks.get(task.id)?.status).toBe("running");
  });

  it("opens a waiting run with the commit turn", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", DAILY);
    const repo = await fx.daemon.addRepo();
    const started = await fx.started("daily", { repo: repo.id, prompt: "need permission" });
    const task = await fx.settled(started.id, "waiting");
    expect(task.session?.pid ?? null).toBeNull();

    const response = await fx.daemon.request(`/tasks/${task.id}/commit`, { method: "POST" });
    expect(response.status).toBe(200);
    expect(["native", "fresh"]).toContain(((await response.json()) as AskCommitResponse).via);
    expect(fx.daemon.ledger.tasks.get(task.id)?.status).toBe("running");
  });
});
