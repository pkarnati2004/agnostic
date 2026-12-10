import type { ApiErrorBody } from "@agnostic/core";
import { afterEach, describe, expect, it } from "vitest";
import { type BotFixture, createBotDaemon } from "./test-bot.js";
import { fixtureProfile } from "./test-detection.js";

let fx: BotFixture;

afterEach(() => fx.close());

const bot = (front: string, body = "Say hello.") => `---\n${front}\n---\n${body}\n`;

async function refused(response: Response, status: number, code: string): Promise<ApiErrorBody> {
  const body = (await response.json()) as ApiErrorBody;
  expect({ status: response.status, code: body.error.code }).toEqual({ status, code });
  return body;
}

describe("POST /bots/:name/run refusals, before any row exists", () => {
  it("answers memory-not-set when no memory folder is set", async () => {
    fx = await createBotDaemon({ memory: false });
    const body = await refused(await fx.run("daily"), 409, "memory-not-set");
    expect(body.error.hint).toContain("agn memory init");
  });

  it("answers bot-not-found for a missing file and bot-file-invalid for a bad key", async () => {
    fx = await createBotDaemon();
    await refused(await fx.run("daily"), 404, "bot-not-found");
    await fx.writeBot("daily", bot("permission_mode: full"));
    const body = await refused(await fx.run("daily"), 400, "bot-file-invalid");
    expect(body.error.message).toContain("permission_mode");
  });

  it("answers bot-connection-unknown naming the connection", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", bot("connections: [nope]"));
    const body = await refused(await fx.run("daily"), 400, "bot-connection-unknown");
    expect(body.error.message).toContain("nope");
  });

  it("answers bot-repo-denied for a repo outside the bot's repos", async () => {
    fx = await createBotDaemon();
    const allowed = await fx.daemon.addRepo();
    const other = await fx.daemon.addRepo();
    await fx.writeBot("daily", bot(`profile: claude-code\nrepos: [${allowed.id}]`));
    await refused(await fx.run("daily", { repo: other.id }), 403, "bot-repo-denied");
  });

  it("answers bot-max-running for a run past maxRunning", async () => {
    fx = await createBotDaemon({ env: { BOT_SLEEP: "30" } });
    await fx.writeBot("daily", bot("profile: claude-code\nmaxRunning: 2"));
    const first = await fx.started("daily");
    const second = await fx.started("daily");
    await refused(await fx.run("daily"), 409, "bot-max-running");
    for (const task of [first, second]) {
      await fx.daemon.request(`/tasks/${task.id}/stop`, { method: "POST" });
      await fx.settled(task.id);
    }
  });

  it("answers bot-permission-denied for a mode above the ceiling", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", bot("profile: claude-code"));
    await refused(await fx.run("daily", { permissionMode: "full" }), 403, "bot-permission-denied");
  });

  it("answers request-invalid for --permission with --attach, which would not apply it", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", bot("profile: claude-code\npermissionMode: full"));
    const body = await refused(
      await fx.run("daily", { attach: true, permissionMode: "edits" }),
      400,
      "request-invalid",
    );
    expect(body.error.message).toContain("unattended runs only");
  });

  it("answers bot-flag-denied for ignoreBudget or skipTests the bot does not allow", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", bot("profile: claude-code"));
    await refused(await fx.run("daily", { ignoreBudget: true }), 403, "bot-flag-denied");
    await refused(await fx.run("daily", { skipTests: true }), 403, "bot-flag-denied");
  });

  it("answers headless-run-unsupported for a profile on a harness with no one-shot form", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", bot("profile: pi"));
    const body = await refused(await fx.run("daily"), 409, "headless-run-unsupported");
    expect(body.error.hint).toContain("claude-code, codex");
  });

  it("answers budget-exceeded for an api-key profile over the daily budget", async () => {
    fx = await createBotDaemon({
      config: "budget:\n  daily_usd: 1\n",
      profiles: [fixtureProfile(null, { billing: "api-key" })],
    });
    fx.daemon.ledger.usage.record(null, [
      {
        ts: new Date().toISOString(),
        harness: "claude-code",
        model: "claude-fable-5-1",
        tokens: 1_000,
        tokensInput: 1_000,
        tokensOutput: 0,
        tokensCacheRead: null,
        tokensCacheWrite: null,
        costUsd: 5,
        source: "transcript",
        ref: "bot-budget-1",
      },
    ]);
    await fx.writeBot("daily", bot("profile: claude-code"));
    await refused(await fx.run("daily"), 409, "budget-exceeded");
  });

  it("leaves no task row behind after any refusal", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", bot("connections: [nope]"));
    await fx.run("daily");
    await fx.writeBot("daily", bot("profile: pi"));
    await fx.run("daily");
    expect(fx.daemon.ledger.tasks.list({ bot: "daily" })).toEqual([]);
  });
});

describe("the run's command", () => {
  it("carries the task id and the route's model flag, as a launch does", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", bot("profile: claude-code:fable:native"));
    const task = await fx.started("daily");
    await fx.settled(task.id, "done");
    expect((await fx.seen(task.id, "args.txt")).trim()).toBe(
      "-p --output-format json --model fable",
    );
    expect(await fx.seen(task.id, "env.txt")).toContain(`AGN_TASK_ID=${task.id}`);
  });

  it("passes the mode asked for when it is under the ceiling", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", bot("profile: claude-code\npermissionMode: full"));
    const task = await fx.started("daily", { permissionMode: "edits" });
    await fx.settled(task.id, "done");
    expect(await fx.seen(task.id, "args.txt")).toContain("--permission-mode acceptEdits");
  });
});
