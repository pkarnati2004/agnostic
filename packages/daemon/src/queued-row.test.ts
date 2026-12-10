import { parseBotFile } from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DaemonContext } from "./app.js";
import { DaemonError } from "./error.js";
import { insertQueued, type QueuedRow } from "./queued-row.js";
import { createTestDaemon, type TestDaemon } from "./test-daemon.js";

let daemon: TestDaemon;
let ctx: DaemonContext;

beforeEach(async () => {
  daemon = await createTestDaemon();
  ctx = { ledger: daemon.ledger, paths: daemon.paths } as unknown as DaemonContext;
});

afterEach(() => daemon.close());

const daily = parseBotFile(
  "---\nprofile: claude-code\nmaxRunning: 1\n---\nSay hello.\n",
  "/memory/bots/daily.md",
  "daily",
);

const row: QueuedRow = {
  profileId: "claude-code:default:native",
  recommendation: null,
  compareId: null,
  origin: "bot",
  bot: daily,
  exclusive: false,
};

describe("insertQueued", () => {
  it("takes a bot's last free slot once: the second insert finds the first row and refuses", async () => {
    const repo = await daemon.addRepo();
    const first = insertQueued(ctx, repo, { prompt: "Say hello." }, row);
    expect(first.status).toBe("queued");
    let refused: unknown = null;
    try {
      insertQueued(ctx, repo, { prompt: "Say hello." }, row);
    } catch (cause) {
      refused = cause;
    }
    expect(refused).toBeInstanceOf(DaemonError);
    expect((refused as DaemonError).code).toBe("bot-max-running");
    expect(daemon.ledger.tasks.list({ bot: "daily" }).map((task) => task.id)).toEqual([first.id]);
  });

  it("refuses an exclusive insert while the bot has any run open, whatever its maxRunning", async () => {
    const repo = await daemon.addRepo();
    const two = { ...row, bot: { ...daily, limits: { ...daily.limits, maxRunning: 2 } } };
    const first = insertQueued(ctx, repo, { prompt: "Say hello." }, two);
    expect(() =>
      insertQueued(ctx, repo, { prompt: "Say hello." }, { ...two, exclusive: true }),
    ).toThrow(`bot daily already has an open run ${first.id}`);
    const second = insertQueued(ctx, repo, { prompt: "Say hello." }, two);
    expect(daemon.ledger.tasks.list({ bot: "daily" })).toHaveLength(2);
    expect(second.status).toBe("queued");
  });
});
