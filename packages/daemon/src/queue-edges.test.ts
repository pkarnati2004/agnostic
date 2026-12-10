import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ApiErrorBody } from "@agnostic/core";
import { afterEach, describe, expect, it } from "vitest";
import { type BotFixture, createBotDaemon } from "./test-bot.js";
import { questionTask, readQueue } from "./test-queue.js";

const DAILY = "---\nprofile: claude-code\n---\nRead the inbox.\n";

let fx: BotFixture;

afterEach(() => fx.close());

async function daily(env: Record<string, string> = {}): Promise<BotFixture> {
  fx = await createBotDaemon({ env });
  await fx.writeBot("daily", DAILY);
  return fx;
}

describe("GET /queue edges", () => {
  it("answers the cursor of its own read, which a later write moves", async () => {
    await daily();
    const first = await readQueue(fx.daemon);
    expect(first.cursor).toBe(fx.daemon.ledger.events.latestId());
    const task = await fx.started("daily");
    await fx.settled(task.id, "done");
    const second = await readQueue(fx.daemon);
    expect(second.cursor).toBeGreaterThan(first.cursor);
    expect(second.cursor).toBe(fx.daemon.ledger.events.latestId());
  });

  it("does not list a run stopped while it slept", async () => {
    await daily({ BOT_SLEEP: "30" });
    const task = await fx.started("daily");
    await fx.daemon.request(`/tasks/${task.id}/stop`, { method: "POST" });
    await fx.settled(task.id, "stopped");
    expect((await readQueue(fx.daemon)).rows).toEqual([]);
  });

  it("omits the question row of a task in an archived repo", async () => {
    await daily();
    const repo = await fx.daemon.addRepo();
    await questionTask(fx.daemon, repo);
    expect((await readQueue(fx.daemon)).rows).toHaveLength(1);
    fx.daemon.ledger.repos.update(repo.id, { status: "archived" });
    expect((await readQueue(fx.daemon)).rows).toEqual([]);
  });

  it("lists every tool the run.json names, in its order", async () => {
    await daily();
    const task = await fx.started("daily", { prompt: "need permission" });
    await fx.settled(task.id, "waiting");
    const record = await fx.record(task.id);
    const path = join(fx.daemon.paths.runs, task.id, "run.json");
    await writeFile(path, `${JSON.stringify({ ...record, needed: ["Bash", "Write"] })}\n`, "utf8");
    expect((await readQueue(fx.daemon)).rows).toEqual([
      {
        kind: "blocked",
        task: expect.objectContaining({ id: task.id }),
        needed: ["Bash", "Write"],
      },
    ]);
  });
});

describe("run routes edges", () => {
  it("answers run-record-invalid naming the file for GET /tasks/:id/result when run.json does not parse", async () => {
    await daily();
    const task = await fx.started("daily");
    await fx.settled(task.id, "done");
    const file = join(fx.daemon.paths.runs, task.id, "run.json");
    await writeFile(file, "{}\n", "utf8");
    const response = await fx.daemon.request(`/tasks/${task.id}/result`);
    expect(response.status).toBe(500);
    const body = (await response.json()) as ApiErrorBody;
    expect(body.error.code).toBe("run-record-invalid");
    expect(body.error.message).toContain(file);
  });

  it("accepts POST /tasks/:id/read on a stopped bot run, and the queue stays empty", async () => {
    await daily({ BOT_SLEEP: "30" });
    const task = await fx.started("daily");
    await fx.daemon.request(`/tasks/${task.id}/stop`, { method: "POST" });
    await fx.settled(task.id, "stopped");
    const response = await fx.daemon.request(`/tasks/${task.id}/read`, { method: "POST" });
    expect(response.status).toBe(200);
    expect((await readQueue(fx.daemon)).rows).toEqual([]);
  });
});
