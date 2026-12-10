import { rm } from "node:fs/promises";
import { join } from "node:path";
import { type ResumeTaskResponse, run } from "@agnostic/core";
import { afterEach, describe, expect, it } from "vitest";
import { type BotFixture, createBotDaemon } from "./test-bot.js";
import { waitFor } from "./test-daemon.js";
import { seedTranscript } from "./test-transcript.js";

const DAILY = "---\nprofile: claude-code\n---\nRead the inbox.\n";

let fx: BotFixture;

afterEach(() => fx.close());

async function waitingRun(): Promise<string> {
  fx = await createBotDaemon();
  await fx.writeBot("daily", DAILY);
  const task = await fx.started("daily", { prompt: "need permission" });
  await fx.settled(task.id, "waiting");
  return task.id;
}

async function resume(id: string): Promise<ResumeTaskResponse> {
  const response = await fx.daemon.request(`/tasks/${id}/resume`, { method: "POST" });
  expect(response.status).toBe(200);
  return (await response.json()) as ResumeTaskResponse;
}

/** What tmux on the test's own socket says the pane was started with. */
async function pane(id: string, format: string): Promise<string> {
  const launch = fx.daemon.launch;
  if (launch === null) {
    throw new Error("the bot daemon runs tmux");
  }
  const args = ["-L", launch.socketName, "list-panes", "-t", `agn-${id}`, "-F", format];
  return (await run("tmux", args, { env: launch.env, inheritEnv: false })).stdout.trim();
}

async function agentLog(contains: string): Promise<string> {
  await waitFor(
    `the fake agent to log ${contains}`,
    async () => (await fx.daemon.launch?.readLog())?.includes(contains) === true,
  );
  return (await fx.daemon.launch?.readLog()) ?? "";
}

describe("agn resume on a run that ended waiting", () => {
  it("hands the session back to the harness in the run directory", async () => {
    const id = await waitingRun();
    await seedTranscript(fx.daemon, "fake-bot-1");

    const resumed = await resume(id);
    const dir = join(fx.daemon.paths.runs, id);
    expect(resumed.via).toBe("native");
    expect(resumed.task.status).toBe("running");
    expect(resumed.task.session).toMatchObject({ sessionId: "fake-bot-1", cwd: dir });
    expect(await pane(id, "#{pane_start_command}")).toMatch(/--resume fake-bot-1$/);
    expect(await agentLog("--resume fake-bot-1")).toContain(`ready cwd=${dir}`);
  });

  it("starts fresh with the bot's instructions when the harness has no transcript", async () => {
    const id = await waitingRun();

    const resumed = await resume(id);
    expect(resumed.via).toBe("fresh");
    expect(resumed.task.session?.cwd).toBe(join(fx.daemon.paths.runs, id));
    const log = await agentLog("## Instructions");
    expect(log).toContain("Read the inbox.");
    expect(log).not.toContain("--resume");
  });
});

describe("a resumed run is still the bot's run", () => {
  it("keeps its id, its origin and its bot name through a native resume", async () => {
    const id = await waitingRun();
    await seedTranscript(fx.daemon, "fake-bot-1");

    const { task } = await resume(id);
    expect(task).toMatchObject({ id, origin: "bot", bot: "daily", repoId: expect.any(String) });
    expect(fx.daemon.ledger.tasks.get(id)).toMatchObject({ origin: "bot", bot: "daily" });
    expect(fx.daemon.ledger.repos.get(task.repoId)?.kind).toBe("home");
  });

  it("answers live, and starts no second session, when the resumed session is still up", async () => {
    const id = await waitingRun();
    await seedTranscript(fx.daemon, "fake-bot-1");
    await resume(id);

    const again = await resume(id);
    expect(again.via).toBe("live");
    expect(again.attach).not.toBeNull();
    expect(again.task.status).toBe("running");
    expect(await pane(id, "#{pane_pid}")).toMatch(/^\d+$/);
  });

  it("starts fresh without Instructions, and logs it, when the bot file was deleted meanwhile", async () => {
    const id = await waitingRun();
    await rm(join(fx.memory, "bots", "daily.md"));

    const resumed = await resume(id);
    expect(resumed.via).toBe("fresh");
    const log = await agentLog("## Spec");
    expect(log).not.toContain("## Instructions");
    await waitFor("the daemon to log the missing file", async () =>
      (await fx.daemon.readLog()).includes("bot file missing"),
    );
  });

  it("resumes a repo run natively in its worktree", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", DAILY);
    const repo = await fx.daemon.addRepo();
    const started = await fx.started("daily", { repo: repo.id, prompt: "need permission" });
    await fx.settled(started.id, "waiting");
    await seedTranscript(fx.daemon, "fake-bot-1");

    const resumed = await resume(started.id);
    const worktree = started.worktreePath;
    expect(worktree).not.toBeNull();
    expect(resumed.via).toBe("native");
    expect(resumed.task).toMatchObject({ origin: "bot", bot: "daily", repoId: repo.id });
    expect(resumed.task.session?.cwd).toBe(worktree);
    expect(await agentLog("--resume fake-bot-1")).toContain("--resume fake-bot-1");
  });
});

describe("agn attach on an unattended run", () => {
  it("points at agn resume", async () => {
    const id = await waitingRun();
    const response = await fx.daemon.request(`/tasks/${id}/attach`);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: {
        code: "session-not-attachable",
        message: `task ${id} runs unattended`,
        hint: `Run \`agn resume ${id}\` to open it as a session.`,
      },
    });
  });
});

describe("agn attach on an --attach bot run", () => {
  it("opens the session as it does for any task", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", DAILY);
    const task = await fx.started("daily", { attach: true });
    expect(task.session?.tmuxSession).not.toBeNull();

    const response = await fx.daemon.request(`/tasks/${task.id}/attach`);
    expect(response.status).toBe(200);
  });
});
