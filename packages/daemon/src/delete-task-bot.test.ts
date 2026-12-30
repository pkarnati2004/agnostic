import { chmod, mkdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { type DeleteTaskResponse, newId, type Repo } from "@agnostic/core";
import { afterEach, describe, expect, it } from "vitest";
import { type BotFixture, createBotDaemon } from "./test-bot.js";

const DAILY = "---\nprofile: claude-code\n---\nRead the inbox.\n";

let fx: BotFixture;

afterEach(() => fx.close());

async function daily(env: Record<string, string> = {}): Promise<BotFixture> {
  fx = await createBotDaemon({ env });
  await fx.writeBot("daily", DAILY);
  return fx;
}

function remove(id: string): Promise<Response> {
  return fx.daemon.request(`/tasks/${id}`, { method: "DELETE" });
}

function exists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false,
  );
}

describe("deleting a bot run", () => {
  it("removes a home run's directory with its result and run.json, and the row", async () => {
    await daily();
    const task = await fx.started("daily");
    await fx.settled(task.id, "done");
    const dir = join(fx.daemon.paths.runs, task.id);
    expect(await exists(join(dir, "result.md"))).toBe(true);
    expect(await exists(join(dir, "run.json"))).toBe(true);

    const response = await remove(task.id);
    expect(response.status).toBe(200);
    // A home run has no worktree: the run directory is not one, so the answer does not claim it.
    expect(await response.json()).toEqual({
      deleted: true,
      taskId: task.id,
      branch: null,
      removedWorktree: false,
    });
    expect(await exists(dir)).toBe(false);
    expect(fx.daemon.ledger.tasks.get(task.id)).toBeNull();
  });

  it("removes a repo run's worktree and the run directory beside it", async () => {
    await daily();
    const repo = await fx.daemon.addRepo();
    const task = await fx.started("daily", { repo: repo.id, prompt: "tidy the readme" });
    await fx.settled(task.id, "done");
    const dir = join(fx.daemon.paths.runs, task.id);
    expect(await exists(dir)).toBe(true);

    const response = await remove(task.id);
    expect(response.status).toBe(200);
    expect(((await response.json()) as DeleteTaskResponse).removedWorktree).toBe(true);
    expect(await exists(task.worktreePath ?? "")).toBe(false);
    expect(await exists(dir)).toBe(false);
    expect(fx.daemon.ledger.tasks.get(task.id)).toBeNull();
  });

  it("refuses a running run and leaves its directory", async () => {
    await daily({ BOT_SLEEP: "30" });
    const task = await fx.started("daily");
    const dir = join(fx.daemon.paths.runs, task.id);

    const response = await remove(task.id);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: "task-active" } });
    expect(await exists(dir)).toBe(true);
    await fx.daemon.request(`/tasks/${task.id}/stop`, { method: "POST" });
    await fx.settled(task.id);
  });

  it("keeps the row when the run directory cannot be removed", async () => {
    await daily();
    const task = await fx.started("daily");
    await fx.settled(task.id, "done");
    const dir = join(fx.daemon.paths.runs, task.id);
    await chmod(fx.daemon.paths.runs, 0o500);
    try {
      const response = await remove(task.id);
      expect(response.status).toBe(409);
      const body = (await response.json()) as { error: { code: string; hint: string } };
      expect(body.error.code).toBe("worktree-remove-failed");
      expect(body.error.hint).toContain(dir);
    } finally {
      await chmod(fx.daemon.paths.runs, 0o700);
    }
    expect(await exists(dir)).toBe(true);
    expect(fx.daemon.ledger.tasks.get(task.id)?.id).toBe(task.id);
  });
});

describe("deleting a task that is not a bot run", () => {
  it("leaves whatever sits at its id under the runs directory", async () => {
    await daily();
    const repo: Repo = await fx.daemon.addRepo();
    const now = new Date().toISOString();
    const task = fx.daemon.ledger.tasks.insert({
      id: newId(),
      repoId: repo.id,
      title: "by hand",
      prompt: "do the thing",
      profileId: "claude-code:default:native",
      worktreePath: null,
      branch: null,
      status: "done",
      origin: "agn",
      baseCommit: null,
      compareId: null,
      bot: null,
      startedBy: null,
      createdAt: now,
      updatedAt: now,
    });
    const dir = join(fx.daemon.paths.runs, task.id);
    await mkdir(dir, { recursive: true });

    const response = await remove(task.id);
    expect(response.status).toBe(200);
    expect(((await response.json()) as DeleteTaskResponse).removedWorktree).toBe(false);
    expect(await exists(dir)).toBe(true);
    expect(fx.daemon.ledger.tasks.get(task.id)).toBeNull();
  });
});
