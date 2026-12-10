import { chmod } from "node:fs/promises";
import { join } from "node:path";
import { isProcessAlive, type Task } from "@agnostic/core";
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

/** The harness's pid and the pid of the tool process it started, once it has written both. */
async function pids(task: Task): Promise<{ harness: number; child: number }> {
  let child = 0;
  await waitFor("the tool process to start", async () => {
    child = Number((await fx.seen(task.id, "child.txt").catch(() => "")).trim());
    return child > 0;
  });
  return { harness: task.session?.pid ?? 0, child };
}

async function gone(pid: number): Promise<void> {
  await waitFor(`pid ${pid} to be gone`, () => !isProcessAlive(pid));
}

describe("the processes a run started", () => {
  it("end with it at the timeout", async () => {
    await daily({ env: { BOT_SLEEP: "30", BOT_CHILD: "30" }, botRunTimeoutMs: 1_000 });
    const task = await fx.started("daily");
    const { harness, child } = await pids(task);
    expect((await fx.settled(task.id)).status).toBe("failed");
    expect(await fx.record(task.id)).toMatchObject({ failure: "timeout" });
    await gone(harness);
    await gone(child);
  });

  it("end with it when it exits on its own", async () => {
    await daily({ env: { BOT_CHILD: "30" } });
    const task = await fx.started("daily");
    const { harness, child } = await pids(task);
    expect((await fx.settled(task.id)).status).toBe("done");
    await gone(harness);
    await gone(child);
  });

  it("end with it on agn stop", async () => {
    await daily({ env: { BOT_SLEEP: "30", BOT_CHILD: "30" } });
    const task = await fx.started("daily");
    const { harness, child } = await pids(task);
    await fx.daemon.request(`/tasks/${task.id}/stop`, { method: "POST" });
    expect((await fx.settled(task.id)).status).toBe("stopped");
    await gone(harness);
    await gone(child);
  });
});

describe("a run whose end cannot be written", () => {
  it("ends failed rather than running, and leaves run.json as it was", async () => {
    await daily({ env: { BOT_SLEEP: "1" } });
    const task = await fx.started("daily");
    const dir = join(fx.daemon.paths.runs, task.id);
    // Neither result.md nor run.json can be written once the process exits.
    await chmod(join(dir, "run.json"), 0o400);
    await chmod(dir, 0o500);
    try {
      expect((await fx.settled(task.id)).status).toBe("failed");
      expect(await fx.record(task.id)).toMatchObject({ status: "running", endedAt: null });
      expect(await fx.daemon.readLog()).toContain("bot run not recorded");
    } finally {
      await chmod(dir, 0o700);
      await chmod(join(dir, "run.json"), 0o600);
    }
  });
});

describe("a result the harness marked as an error", () => {
  it("ends failed with failure error, though the harness exited 0", async () => {
    await daily({ env: { BOT_IS_ERROR: "true", BOT_RESULT: "Reached the turn limit." } });
    const task = await fx.started("daily");
    expect((await fx.settled(task.id)).status).toBe("failed");
    expect(await fx.record(task.id)).toMatchObject({
      status: "failed",
      failure: "error",
      exitCode: 0,
      sessionId: "fake-bot-1",
    });
  });
});
