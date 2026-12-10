import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import { isProcessAlive, RunRecordSchema, readTaskNote, type Task } from "@agnostic/core";
import { harnessDefinition } from "@agnostic/registry";
import { afterEach, describe, expect, it } from "vitest";
import { type BotFixture, createBotDaemon } from "./test-bot.js";
import { waitFor } from "./test-daemon.js";

const DAILY = "---\nprofile: claude-code\n---\nRead the inbox.\n\n  Then write one summary.\n";

let fx: BotFixture;

afterEach(() => fx.close());

async function daily(opts: Parameters<typeof createBotDaemon>[0] = {}): Promise<BotFixture> {
  fx = await createBotDaemon(opts);
  await fx.writeBot("daily", DAILY);
  return fx;
}

describe("an unattended home run", () => {
  it("runs the fake one-shot harness in its run directory and records the result", async () => {
    await daily();
    const task = await fx.started("daily");
    expect(task).toMatchObject({ origin: "bot", bot: "daily", status: "running", title: "daily" });
    expect(task.session).toMatchObject({
      tmuxSession: null,
      cwd: join(fx.daemon.paths.runs, task.id),
    });
    expect(task.session?.pid).toBeGreaterThan(0);
    const repo = fx.daemon.ledger.repos.get(task.repoId);
    expect(repo?.kind).toBe("home");

    const done = await fx.settled(task.id, "done");
    expect(done.session?.sessionId).toBe("fake-bot-1");
    const dir = join(fx.daemon.paths.runs, task.id);
    expect(await readFile(join(dir, "result.md"), "utf8")).toBe("fake bot result");
    const record = RunRecordSchema.parse(await fx.record(task.id));
    expect(record).toMatchObject({ status: "done", sessionId: "fake-bot-1", needed: [] });
    expect(record).toMatchObject({ failure: null, exitCode: 0, bot: "daily", taskId: task.id });
    expect(await fx.seen(task.id, "env.txt")).toContain(`PWD=${await realpath(dir)}`);
  });

  it("sends the instructions verbatim between the task line and the spec, with Memory", async () => {
    await daily();
    const task = await fx.started("daily", { prompt: "only today's notes" });
    expect(task.title).toBe("daily: only today's notes");
    await fx.settled(task.id, "done");
    const prompt = await fx.seen(task.id, "prompt.txt");
    const at = (heading: string) => prompt.indexOf(heading);
    expect(at("# Task")).toBe(0);
    expect(prompt).toContain(
      "## Instructions\n\nRead the inbox.\n\n  Then write one summary.\n\nDo not push or open a pull request.\n\n## Spec\n\nonly today's notes",
    );
    expect(at("## Instructions")).toBeLessThan(at("## Spec"));
    expect(prompt).toContain(`## Memory\n\nYour memory folder is \`${fx.memory}`);
    expect(prompt).toContain(join(fx.memory, "inbox"));
  });

  it("launches with the row's default flags and no relaxed approval", async () => {
    await daily();
    const task = await fx.started("daily");
    await fx.settled(task.id, "done");
    const args = (await fx.seen(task.id, "args.txt")).trim();
    const form = harnessDefinition("claude-code").headlessRun;
    expect(args).toBe([...(form?.args ?? []), ...(form?.permission.default ?? [])].join(" "));
    expect(args).not.toContain("dangerously");
  });

  it("writes no task note and no .ag under the runs directory", async () => {
    await daily();
    const task = await fx.started("daily");
    await fx.settled(task.id, "done");
    await expect(stat(join(fx.daemon.paths.runs, ".ag"))).rejects.toThrow();
    const files = await readdir(join(fx.daemon.paths.runs, task.id));
    expect(files).toEqual(expect.arrayContaining(["result.md", "run.json"]));
    expect(files).not.toContain(".ag");
  });

  it("ends failed with failure exit when the harness exits non-zero", async () => {
    await daily({ env: { BOT_EXIT: "1" } });
    const task = await fx.started("daily");
    expect((await fx.settled(task.id)).status).toBe("failed");
    expect(await fx.record(task.id)).toMatchObject({
      status: "failed",
      failure: "exit",
      exitCode: 1,
    });
  });

  it("ends failed with failure timeout past the ceiling, and the process is gone", async () => {
    await daily({ env: { BOT_SLEEP: "30" }, botRunTimeoutMs: 300 });
    const task = await fx.started("daily");
    const pid = task.session?.pid ?? 0;
    expect((await fx.settled(task.id)).status).toBe("failed");
    expect(await fx.record(task.id)).toMatchObject({ failure: "timeout", exitCode: null });
    expect(isProcessAlive(pid)).toBe(false);
  });

  it("ends stopped when agn stop ends the process", async () => {
    await daily({ env: { BOT_SLEEP: "30" } });
    const task = await fx.started("daily");
    await waitFor(
      "the harness to be up",
      async () => (await fx.seen(task.id, "pid.txt").catch(() => "")) !== "",
    );
    const response = await fx.daemon.request(`/tasks/${task.id}/stop`, { method: "POST" });
    expect(response.status).toBe(200);
    expect((await fx.settled(task.id)).status).toBe("stopped");
    await waitFor(
      "run.json to say stopped",
      async () => (await fx.record(task.id)).status === "stopped",
    );
    expect(await fx.record(task.id)).toMatchObject({ status: "stopped", failure: null });
    expect(isProcessAlive(task.session?.pid ?? 0)).toBe(false);
  });
});

describe("an --attach home run", () => {
  it("launches in tmux in its run directory and writes no .ag under runs", async () => {
    await daily();
    const response = await fx.run("daily", { attach: true });
    expect(response.status).toBe(201);
    const { task, attach } = (await response.json()) as { task: Task; attach: unknown };
    expect(attach).not.toBeNull();
    expect(task.session?.tmuxSession).not.toBeNull();
    expect(task.session?.cwd).toBe(join(fx.daemon.paths.runs, task.id));
    await expect(stat(join(fx.daemon.paths.runs, ".ag"))).rejects.toThrow();
    await fx.daemon.request(`/tasks/${task.id}/stop`, { method: "POST" });
    await fx.settled(task.id);
  });
});

describe("an unattended repo run", () => {
  it("runs in the task's worktree with the same sections and Before you finish", async () => {
    await daily();
    const repo = await fx.daemon.addRepo();
    const task = await fx.started("daily", { repo: repo.id, prompt: "tidy the readme" });
    expect(task.repoId).toBe(repo.id);
    expect(task.worktreePath).not.toBeNull();
    await fx.settled(task.id, "done");
    const worktree = await realpath(task.worktreePath ?? "");
    expect(await fx.seen(task.id, "env.txt")).toContain(`PWD=${worktree}`);
    const prompt = await fx.seen(task.id, "prompt.txt");
    for (const heading of ["# Task", "## Instructions", "## Spec", "## Before you finish"]) {
      expect(prompt).toContain(heading);
    }
    expect(await readFile(join(fx.daemon.paths.runs, task.id, "result.md"), "utf8")).toBe(
      "fake bot result",
    );
  });

  it("demotes a ## line in the run prompt so it stays inside the note's Spec", async () => {
    await daily();
    const repo = await fx.daemon.addRepo();
    const prompt = "tidy the readme\n\n## Acceptance\n\nall links work";
    const task = await fx.started("daily", { repo: repo.id, prompt });
    await fx.settled(task.id, "done");
    const note = await readTaskNote(repo.path, task.id);
    expect(note?.spec).toBe("tidy the readme\n\n### Acceptance\n\nall links work");
    expect(note?.acceptance).toBeNull();
  });
});
