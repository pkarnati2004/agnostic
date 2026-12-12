import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type BotFixture, createBotDaemon } from "./test-bot.js";
import { waitFor } from "./test-daemon.js";
import { questionTask, readQueue } from "./test-queue.js";

const DAILY = "---\nprofile: claude-code\n---\nRead the inbox.\n";

let fx: BotFixture;

afterEach(() => fx.close());

async function daily(env: Record<string, string> = {}): Promise<BotFixture> {
  fx = await createBotDaemon({ env });
  await fx.writeBot("daily", DAILY);
  return fx;
}

async function finished(status: "done" | "failed" | "waiting", prompt?: string): Promise<string> {
  const task = await fx.started("daily", prompt === undefined ? {} : { prompt });
  await fx.settled(task.id, status);
  return task.id;
}

describe("GET /queue", () => {
  it("answers no rows and the cursor when nothing needs the user", async () => {
    await daily();
    const queue = await readQueue(fx.daemon);
    expect(queue).toEqual({ rows: [], cursor: fx.daemon.ledger.events.latestId() });
  });

  it("lists a run that ended done as one unread result, with the cursor of its snapshot", async () => {
    await daily();
    const id = await finished("done");
    const queue = await readQueue(fx.daemon);
    expect(queue.rows).toEqual([
      {
        kind: "result",
        task: expect.objectContaining({
          id,
          origin: "bot",
          status: "done",
          worktreePresent: false,
        }),
        failure: null,
        hasResult: true,
      },
    ]);
    expect(queue.cursor).toBe(fx.daemon.ledger.events.latestId());
  });

  it("lists a run blocked on a refused tool with the tools it needed", async () => {
    await daily();
    const id = await finished("waiting", "need permission");
    expect((await readQueue(fx.daemon)).rows).toEqual([
      { kind: "blocked", task: expect.objectContaining({ id }), needed: ["Bash"] },
    ]);
  });

  it("lists a run that exited non-zero as a failed result", async () => {
    await daily({ BOT_EXIT: "1" });
    const id = await finished("failed");
    expect((await readQueue(fx.daemon)).rows).toEqual([
      expect.objectContaining({ kind: "result", task: expect.objectContaining({ id }) }),
    ]);
    expect((await readQueue(fx.daemon)).rows[0]).toMatchObject({ failure: "exit" });
  });

  it("does not list a run the user stopped", async () => {
    await daily({ BOT_SLEEP: "30" });
    const task = await fx.started("daily");
    const stop = await fx.daemon.request(`/tasks/${task.id}/stop`, { method: "POST" });
    expect(stop.status).toBe(200);
    await fx.settled(task.id, "stopped");
    expect((await readQueue(fx.daemon)).rows).toEqual([]);
  });

  it("puts the oldest updatedAt first whatever the kind", async () => {
    await daily();
    const result = await finished("done");
    const question = await questionTask(fx.daemon, await fx.daemon.addRepo());
    const blocked = await finished("waiting", "need permission");
    const rows = (await readQueue(fx.daemon)).rows;
    expect(rows.map((row) => [row.kind, row.task.id])).toEqual([
      ["result", result],
      ["question", question.id],
      ["blocked", blocked],
    ]);
  });

  it("omits the rows of a repo that is not active", async () => {
    await daily();
    const repo = await fx.daemon.addRepo();
    await fx.writeBot("reader", `---\nprofile: claude-code\nrepos: [${repo.id}]\n---\nRead it.\n`);
    const run = await fx.started("reader", { repo: repo.id });
    await fx.settled(run.id, "done");
    const other = await fx.daemon.addRepo();
    await questionTask(fx.daemon, other);
    expect((await readQueue(fx.daemon)).rows).toHaveLength(2);

    expect((await fx.daemon.request(`/repos/${repo.id}/close`, { method: "POST" })).status).toBe(
      200,
    );
    // A waiting task makes its repo busy to the close route, so the ledger closes this one.
    fx.daemon.ledger.repos.update(other.id, { status: "archived" });
    expect((await readQueue(fx.daemon)).rows).toEqual([]);
  });

  it("keeps a run whose run.json does not parse, with nothing read from it", async () => {
    await daily();
    const id = await finished("done");
    await writeFile(join(fx.daemon.paths.runs, id, "run.json"), "{}\n", "utf8");
    expect((await readQueue(fx.daemon)).rows).toEqual([
      { kind: "result", task: expect.objectContaining({ id }), failure: null, hasResult: true },
    ]);
    await waitFor("the warning", async () =>
      (await fx.daemon.readLog()).includes("run.json not read"),
    );
  });
});
