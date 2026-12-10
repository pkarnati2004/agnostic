import { writeFile } from "node:fs/promises";
import type { ApiErrorBody } from "@agnostic/core";
import { afterEach, describe, expect, it } from "vitest";
import { type BotFixture, createBotDaemon } from "./test-bot.js";
import { fixtureProfile } from "./test-detection.js";

let fx: BotFixture;

afterEach(() => fx.close());

const bot = (front: string) => `---\n${front}\n---\nSay hello.\n`;

async function codeOf(response: Response): Promise<string> {
  return ((await response.json()) as ApiErrorBody).error.code;
}

async function addLinear(): Promise<void> {
  await fx.daemon.request("/connections", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "linear", url: "https://mcp.linear.app/mcp", headers: {} }),
  });
}

function spend(dollars: number): void {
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
      costUsd: dollars,
      source: "transcript",
      ref: `lift-${dollars}`,
    },
  ]);
}

describe("each refusal lifts when the bot's file or the request changes", () => {
  it("memory-not-set and bot-not-found lift once the folder and the file exist", async () => {
    fx = await createBotDaemon({ memory: false });
    expect(await codeOf(await fx.run("daily"))).toBe("memory-not-set");
    await writeFile(fx.daemon.paths.config, `memory:\n  path: ${fx.memory}\n`, "utf8");
    expect(await codeOf(await fx.run("daily"))).toBe("bot-not-found");
    await fx.writeBot("daily", bot("profile: claude-code"));
    expect((await fx.run("daily")).status).toBe(201);
  });

  it("bot-connection-unknown lifts once agn connect knows the name", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", bot("profile: claude-code\nconnections: [linear]"));
    expect(await codeOf(await fx.run("daily"))).toBe("bot-connection-unknown");
    await addLinear();
    expect((await fx.run("daily")).status).toBe(201);
  });

  it("bot-repo-denied lifts when the repo is listed, or repos is all", async () => {
    fx = await createBotDaemon();
    const other = await fx.daemon.addRepo();
    await fx.writeBot("daily", bot("profile: claude-code\nrepos: []"));
    expect(await codeOf(await fx.run("daily", { repo: other.id }))).toBe("bot-repo-denied");
    await fx.writeBot("daily", bot(`profile: claude-code\nrepos: [${other.id}]`));
    expect((await fx.run("daily", { repo: other.id })).status).toBe(201);
    await fx.writeBot("daily", bot("profile: claude-code\nrepos: all"));
    expect((await fx.run("daily", { repo: other.id })).status).toBe(201);
  });

  it("bot-permission-denied lifts when the ceiling is raised to the mode asked for", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", bot("profile: claude-code\npermissionMode: edits"));
    expect(await codeOf(await fx.run("daily", { permissionMode: "full" }))).toBe(
      "bot-permission-denied",
    );
    expect((await fx.run("daily", { permissionMode: "edits" })).status).toBe(201);
    expect((await fx.run("daily", { permissionMode: "default" })).status).toBe(201);
    await fx.writeBot("daily", bot("profile: claude-code\npermissionMode: full\nmaxRunning: 9"));
    expect((await fx.run("daily", { permissionMode: "full" })).status).toBe(201);
  });

  it("bot-flag-denied lifts with allowIgnoreBudget and allowSkipTests", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", bot("profile: claude-code\nmaxRunning: 9"));
    expect(await codeOf(await fx.run("daily", { ignoreBudget: true }))).toBe("bot-flag-denied");
    expect(await codeOf(await fx.run("daily", { skipTests: true }))).toBe("bot-flag-denied");
    await fx.writeBot(
      "daily",
      bot("profile: claude-code\nmaxRunning: 9\nallowIgnoreBudget: true\nallowSkipTests: true"),
    );
    expect((await fx.run("daily", { ignoreBudget: true, skipTests: true })).status).toBe(201);
  });

  it("headless-run-unsupported lifts when profile names a harness with a one-shot form", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", bot("profile: pi"));
    expect(await codeOf(await fx.run("daily"))).toBe("headless-run-unsupported");
    await fx.writeBot("daily", bot("profile: claude-code"));
    expect((await fx.run("daily")).status).toBe(201);
  });

  it("budget-exceeded lifts with allowIgnoreBudget and --ignore-budget, or with a higher budget", async () => {
    fx = await createBotDaemon({
      config: "budget:\n  daily_usd: 1\n",
      profiles: [fixtureProfile(null, { billing: "api-key" })],
    });
    spend(5);
    await fx.writeBot("daily", bot("profile: claude-code\nmaxRunning: 9"));
    expect(await codeOf(await fx.run("daily"))).toBe("budget-exceeded");
    expect(await codeOf(await fx.run("daily", { ignoreBudget: true }))).toBe("bot-flag-denied");
    await fx.writeBot("daily", bot("profile: claude-code\nmaxRunning: 9\nallowIgnoreBudget: true"));
    expect(await codeOf(await fx.run("daily"))).toBe("budget-exceeded");
    expect((await fx.run("daily", { ignoreBudget: true })).status).toBe(201);
  });
});

describe("a bot that would fail two checks reports the earlier one", () => {
  // The order is the order of the code in startBotRun: the file, its connections, the repo, the
  // run count, the permission mode, the two flags, then the profile and the budget.
  async function open(front: string, env: Record<string, string> = {}): Promise<BotFixture> {
    fx = await createBotDaemon({
      env,
      config: "budget:\n  daily_usd: 1\n",
      profiles: [
        fixtureProfile(null, { billing: "api-key" }),
        fixtureProfile(null, { harness: "pi", billing: "api-key" }),
      ],
    });
    spend(5);
    await fx.writeBot("daily", bot(front));
    return fx;
  }

  it("connections before repo", async () => {
    await open("profile: claude-code\nconnections: [nope]\nrepos: []");
    const other = await fx.daemon.addRepo();
    expect(await codeOf(await fx.run("daily", { repo: other.id }))).toBe("bot-connection-unknown");
  });

  it("repo before the run count", async () => {
    await open("profile: claude-code\nrepos: []\nmaxRunning: 0");
    const other = await fx.daemon.addRepo();
    expect(await codeOf(await fx.run("daily", { repo: other.id }))).toBe("bot-repo-denied");
  });

  it("the run count before permission mode", async () => {
    await open("profile: claude-code\nmaxRunning: 0");
    expect(await codeOf(await fx.run("daily", { permissionMode: "full" }))).toBe("bot-max-running");
  });

  it("permission mode before the flags", async () => {
    await open("profile: claude-code");
    const body = { permissionMode: "full", ignoreBudget: true } as const;
    expect(await codeOf(await fx.run("daily", body))).toBe("bot-permission-denied");
  });

  it("the flags before the profile", async () => {
    await open("profile: pi");
    expect(await codeOf(await fx.run("daily", { skipTests: true }))).toBe("bot-flag-denied");
  });

  it("the profile before the budget", async () => {
    await open("profile: pi");
    expect(await codeOf(await fx.run("daily"))).toBe("headless-run-unsupported");
  });
});
