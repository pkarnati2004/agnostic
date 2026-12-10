import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { isProcessAlive, newId, type TaskListResponse } from "@agnostic/core";
import { afterEach, describe, expect, it } from "vitest";
import { type BotFixture, createBotDaemon } from "./test-bot.js";
import { waitFor } from "./test-daemon.js";

const DAILY = "---\nprofile: claude-code\n---\nRead the inbox.\n";

let fx: BotFixture;

afterEach(() => fx.close());

async function daily(opts: Parameters<typeof createBotDaemon>[0] = {}): Promise<BotFixture> {
  fx = await createBotDaemon(opts);
  await fx.writeBot("daily", DAILY);
  return fx;
}

describe("a run that is blocked on a permission", () => {
  it("ends waiting with the tools named, and keeps the message and the session", async () => {
    await daily();
    const task = await fx.started("daily", { prompt: "I need permission to list files" });
    const waiting = await fx.settled(task.id, "waiting");
    expect(waiting.session).toMatchObject({
      sessionId: "fake-bot-1",
      pid: null,
      tmuxSession: null,
    });
    expect(await fx.record(task.id)).toMatchObject({
      status: "waiting",
      needed: ["Bash"],
      failure: null,
      exitCode: 0,
      sessionId: "fake-bot-1",
    });
    expect(await readFile(join(fx.daemon.paths.runs, task.id, "result.md"), "utf8")).toBe(
      "fake bot result",
    );
    const listed = await fx.daemon.request("/tasks?status=waiting");
    expect(((await listed.json()) as TaskListResponse).tasks.map((row) => row.id)).toEqual([
      task.id,
    ]);
  });

  it("does not count a waiting run as finished: it still holds one of maxRunning", async () => {
    await daily();
    await fx.writeBot("daily", "---\nprofile: claude-code\nmaxRunning: 1\n---\nGo.\n");
    const task = await fx.started("daily", { prompt: "need permission" });
    await fx.settled(task.id, "waiting");
    const second = await fx.run("daily");
    expect(second.status).toBe(409);
  });
});

describe("a run that fails", () => {
  it("is failed with failure no-result when it exits 0 with output that is not a result", async () => {
    await daily({ env: { BOT_RAW: "this is not json" } });
    const task = await fx.started("daily");
    expect((await fx.settled(task.id)).status).toBe("failed");
    expect(await fx.record(task.id)).toMatchObject({
      status: "failed",
      failure: "no-result",
      exitCode: 0,
      sessionId: null,
      needed: [],
    });
    expect(
      await readFile(join(fx.daemon.paths.runs, task.id, "result.md"), "utf8").catch(() => null),
    ).toBeNull();
  });

  it("keeps the session id and message a failed exit still printed", async () => {
    await daily({ env: { BOT_EXIT: "3", BOT_RESULT: "half done" } });
    const task = await fx.started("daily");
    const failed = await fx.settled(task.id, "failed");
    expect(failed.session).toMatchObject({ sessionId: "fake-bot-1", pid: null });
    expect(await fx.record(task.id)).toMatchObject({
      failure: "exit",
      exitCode: 3,
      sessionId: "fake-bot-1",
    });
    expect(await readFile(join(fx.daemon.paths.runs, task.id, "result.md"), "utf8")).toBe(
      "half done",
    );
  });

  it("is failed with failure exit and the code the harness exited with", async () => {
    await daily({ env: { BOT_EXIT: "127" } });
    const task = await fx.started("daily");
    expect((await fx.settled(task.id)).status).toBe("failed");
    expect(await fx.record(task.id)).toMatchObject({ failure: "exit", exitCode: 127 });
  });
});

describe("what a run leaves, and when", () => {
  it("writes result.md and run.json before the status says the run is over", async () => {
    await daily();
    const task = await fx.started("daily");
    let seen: { result: string | null; record: string } | null = null;
    await waitFor("the run to close", async () => {
      if (fx.daemon.ledger.tasks.get(task.id)?.status === "running") {
        return false;
      }
      const dir = join(fx.daemon.paths.runs, task.id);
      seen = {
        result: await readFile(join(dir, "result.md"), "utf8").catch(() => null),
        record: (await fx.record(task.id)).status,
      };
      return true;
    });
    expect(seen).toEqual({ result: "fake bot result", record: "done" });
  });

  it("writes run.json as running with no end while the process is up", async () => {
    await daily({ env: { BOT_SLEEP: "30" } });
    const task = await fx.started("daily");
    expect(await fx.record(task.id)).toMatchObject({
      status: "running",
      endedAt: null,
      exitCode: null,
      sessionId: null,
      failure: null,
    });
    await fx.daemon.request(`/tasks/${task.id}/stop`, { method: "POST" });
    await fx.settled(task.id);
  });

  it("clears the pid and records the session id once the process is gone", async () => {
    await daily();
    const task = await fx.started("daily");
    const pid = task.session?.pid ?? 0;
    const done = await fx.settled(task.id, "done");
    await waitFor(
      "the pid to be cleared",
      () => fx.daemon.ledger.tasks.get(task.id)?.session?.pid === null,
    );
    expect(done.session?.sessionId).toBe("fake-bot-1");
    expect(isProcessAlive(pid)).toBe(false);
  });

  it("leaves the hooks the harness reads in the run directory, beside the run's own files", async () => {
    await daily();
    const task = await fx.started("daily");
    await fx.settled(task.id, "done");
    const files = await readdir(join(fx.daemon.paths.runs, task.id));
    expect(files.sort()).toEqual([".claude", "result.md", "run.json"]);
    const hooks = await readFile(
      join(fx.daemon.paths.runs, task.id, ".claude", "settings.local.json"),
      "utf8",
    );
    expect(hooks).toContain("hooks");
  });
});

describe("a run the daemon is waiting on", () => {
  it("is not marked stopped by reconcile while its process is between spawn and its record", async () => {
    await daily({ env: { BOT_SLEEP: "30" } });
    const task = await fx.started("daily");
    const real = task.session;
    if (!real) {
      throw new Error("the run has no session");
    }
    // A pid that is gone is what reconcile reads as a dead run; only the tracker stops it.
    const dead = 2 ** 22 - 7;
    expect(isProcessAlive(dead)).toBe(false);
    // The control: the same row with nobody tracking it is settled stopped by the same read.
    const now = new Date().toISOString();
    const untracked = fx.daemon.ledger.tasks.insert({
      ...task,
      id: newId(),
      status: "queued",
      session: undefined,
      createdAt: now,
      updatedAt: now,
    });
    fx.daemon.ledger.tasks.start(untracked.id, {
      branch: null,
      baseCommit: null,
      session: { ...real, pid: dead },
    });
    const control = await fx.daemon.request(`/tasks/${untracked.id}`);
    expect(((await control.json()) as { task: { status: string } }).task.status).toBe("stopped");
    fx.daemon.ledger.tasks.setSession(task.id, { ...real, pid: dead });
    const read = await fx.daemon.request(`/tasks/${task.id}`);
    expect(((await read.json()) as { task: { status: string } }).task.status).toBe("running");
    fx.daemon.ledger.tasks.setSession(task.id, real);
    await fx.daemon.request(`/tasks/${task.id}/stop`, { method: "POST" });
    expect((await fx.settled(task.id)).status).toBe("stopped");
  });
});

describe("a Codex run", () => {
  it("never ends waiting: its adapter names no denials, whatever the run printed", async () => {
    // A refused tool in Claude Code's words, then the two events `codex exec --json` prints.
    const raw = [
      '{"type":"result","permission_denials":[{"tool_name":"Bash"}]}',
      '{"type":"thread.started","thread_id":"codex-1"}',
      '{"type":"item.completed","item":{"type":"agent_message","text":"sandbox refused ls"}}',
    ].join("\n");
    fx = await createBotDaemon({ env: { BOT_RAW: raw } });
    await fx.writeBot("daily", "---\nprofile: codex\n---\nRead the inbox.\n");
    const task = await fx.started("daily", { prompt: "need permission" });
    expect(task.profileId).toBe("codex:default:native");
    expect((await fx.settled(task.id)).status).toBe("done");
    expect(await fx.record(task.id)).toMatchObject({
      status: "done",
      needed: [],
      sessionId: "codex-1",
    });
  });
});
