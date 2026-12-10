import { newId, type Task } from "@agnostic/core";
import { afterEach, describe, expect, it } from "vitest";
import { type BotFixture, createBotDaemon } from "./test-bot.js";

let fx: BotFixture;

afterEach(() => fx.close());

const bot = (maxRunning: number) =>
  `---\nprofile: claude-code\nmaxRunning: ${maxRunning}\n---\nSay hello.\n`;

async function stop(task: Task): Promise<void> {
  await fx.daemon.request(`/tasks/${task.id}/stop`, { method: "POST" });
  await fx.settled(task.id);
}

describe("maxRunning", () => {
  it("counts home and repo runs together, refuses the third, and allows one after one ends", async () => {
    fx = await createBotDaemon({ env: { BOT_SLEEP: "30" } });
    await fx.writeBot("daily", bot(2));
    const repo = await fx.daemon.addRepo();
    const home = await fx.started("daily");
    const inRepo = await fx.started("daily", { repo: repo.id });
    expect(await fx.run("daily")).toMatchObject({ status: 409 });
    expect(await fx.run("daily", { repo: repo.id })).toMatchObject({ status: 409 });

    await stop(home);
    const third = await fx.started("daily");
    expect(third.status).toBe("running");
    await stop(third);
    await stop(inRepo);
  });

  it("counts a queued run, and does not count a run that has ended", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", bot(1));
    const first = await fx.started("daily");
    await fx.settled(first.id, "done");
    // A done run holds no slot.
    const second = await fx.started("daily");
    await fx.settled(second.id, "done");

    const now = new Date().toISOString();
    const queued = fx.daemon.ledger.tasks.insert({
      ...second,
      id: newId(),
      status: "queued",
      session: undefined,
      createdAt: now,
      updatedAt: now,
    });
    const refused = await fx.run("daily");
    expect(refused.status).toBe(409);
    expect(await refused.text()).toContain("bot-max-running");
    fx.daemon.ledger.tasks.setStatus(queued.id, "failed");
    expect((await fx.run("daily")).status).toBe(201);
  });

  it("counts only this bot's runs", async () => {
    fx = await createBotDaemon({ env: { BOT_SLEEP: "30" } });
    await fx.writeBot("daily", bot(1));
    await fx.writeBot("weekly", bot(1));
    const first = await fx.started("daily");
    const other = await fx.started("weekly");
    expect(await fx.run("daily")).toMatchObject({ status: 409 });
    await stop(first);
    await stop(other);
  });

  it("is not held by a run whose process died unseen", async () => {
    fx = await createBotDaemon({ env: { BOT_SLEEP: "30" } });
    await fx.writeBot("daily", bot(1));
    const first = await fx.started("daily");
    const real = first.session;
    if (!real) {
      throw new Error("the run has no session");
    }
    await stop(first);
    const now = new Date().toISOString();
    // A row that says running with a pid nobody holds: agn was killed with the run under way.
    const ghost = fx.daemon.ledger.tasks.insert({
      ...first,
      id: newId(),
      status: "queued",
      session: undefined,
      createdAt: now,
      updatedAt: now,
    });
    fx.daemon.ledger.tasks.start(ghost.id, {
      branch: null,
      baseCommit: null,
      session: { ...real, pid: 2 ** 22 - 7 },
    });
    expect((await fx.run("daily")).status).toBe(201);
  });
});
