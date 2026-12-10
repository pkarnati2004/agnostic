import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ApiErrorBody, BotResponse, BotsResponse } from "@agnostic/core";
import { BOT_TEMPLATE } from "@agnostic/core";
import { afterEach, describe, expect, it } from "vitest";
import { type BotFixture, createBotDaemon } from "../test-bot.js";

const FULL = [
  "---",
  "profile: claude-code",
  "connections: [linear, github]",
  "repos: [r7k2m4pqrs, h8m3k2pqrs]",
  "maxRunning: 5",
  "permissionMode: edits",
  "allowIgnoreBudget: true",
  "allowSkipTests: true",
  "allowPush: true",
  "allowPr: true",
  "---",
  "Read the inbox.",
  "",
  "Summarize it.",
  "",
].join("\n");

const EXPECTED_LIMITS = {
  repos: ["r7k2m4pqrs", "h8m3k2pqrs"],
  maxRunning: 5,
  permissionMode: "edits",
  allowIgnoreBudget: true,
  allowSkipTests: true,
  allowPush: true,
  allowPr: true,
};

let fx: BotFixture;

afterEach(() => fx.close());

async function call(method: string, path: string, body?: unknown): Promise<Response> {
  return fx.daemon.request(path, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
}

describe("a bot file with every key set", () => {
  it("comes back equal from POST, GET /bots and GET /bots/:name", async () => {
    fx = await createBotDaemon();
    const added = (await (
      await call("POST", "/bots", { name: "full", text: FULL })
    ).json()) as BotResponse;
    const listed = (await (await call("GET", "/bots")).json()) as BotsResponse;
    const shown = (await (await call("GET", "/bots/full")).json()) as BotResponse;
    for (const bot of [added.bot, listed.bots[0], shown.bot]) {
      expect(bot).toMatchObject({
        name: "full",
        profile: "claude-code",
        connections: ["linear", "github"],
        limits: EXPECTED_LIMITS,
        instructions: "Read the inbox.\n\nSummarize it.",
        problem: null,
        unknownConnections: ["linear", "github"],
      });
    }
    expect(listed.bots).toHaveLength(1);
    expect(await readFile(join(fx.memory, "bots", "full.md"), "utf8")).toBe(FULL);
  });
});

describe("POST /bots writes", () => {
  it("names a front-matter key agn does not have, and writes no file", async () => {
    fx = await createBotDaemon();
    const text = "---\npermission_mode: edits\n---\nGo.\n";
    const response = await call("POST", "/bots", { name: "daily", text });
    expect(response.status).toBe(400);
    const { error } = (await response.json()) as ApiErrorBody;
    expect(error.code).toBe("bot-file-invalid");
    expect(error.message).toContain("permission_mode");
    expect(await readdir(join(fx.memory, "bots"))).toEqual([]);
  });

  it("writes the template byte for byte when there is no text", async () => {
    fx = await createBotDaemon();
    const response = await call("POST", "/bots", { name: "fresh" });
    expect(response.status).toBe(201);
    expect(await readFile(join(fx.memory, "bots", "fresh.md"), "utf8")).toBe(BOT_TEMPLATE);
  });

  it("makes the bots folder when it is missing", async () => {
    fx = await createBotDaemon();
    const root = join(fx.memory, "bare");
    await mkdir(root);
    await writeFile(fx.daemon.paths.config, `memory:\n  path: ${root}\n`);
    expect((await call("POST", "/bots", { name: "daily" })).status).toBe(201);
    expect(await readdir(join(root, "bots"))).toEqual(["daily.md"]);
  });

  it("answers 409 bot-exists for a second POST and leaves the first file as it was", async () => {
    fx = await createBotDaemon();
    await call("POST", "/bots", { name: "full", text: FULL });
    const again = await call("POST", "/bots", {
      name: "full",
      text: "---\nmaxRunning: 9\n---\nOther.\n",
    });
    expect(again.status).toBe(409);
    expect(((await again.json()) as ApiErrorBody).error.code).toBe("bot-exists");
    expect(await readFile(join(fx.memory, "bots", "full.md"), "utf8")).toBe(FULL);
  });
});

describe("GET /bots rows", () => {
  it("sorts by name whatever order the files were written in", async () => {
    fx = await createBotDaemon();
    for (const name of ["weekly", "alpha", "daily", "Beta"]) {
      await fx.writeBot(name, "---\nprofile: claude-code\n---\nGo.\n");
    }
    const { bots } = (await (await call("GET", "/bots")).json()) as BotsResponse;
    expect(bots.map((bot) => bot.name)).toEqual(["Beta", "alpha", "daily", "weekly"]);
  });

  it("skips a directory and a file that is not .md", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", "---\nprofile: claude-code\n---\nGo.\n");
    await mkdir(join(fx.memory, "bots", "nested.md"));
    await writeFile(join(fx.memory, "bots", "notes.txt"), "not a bot");
    const { bots } = (await (await call("GET", "/bots")).json()) as BotsResponse;
    expect(bots.map((bot) => bot.name)).toEqual(["daily"]);
  });

  it("counts open runs of that bot only, not a done run or another bot's", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", "---\nprofile: claude-code\nmaxRunning: 9\n---\nGo.\n");
    await fx.writeBot("weekly", "---\nprofile: claude-code\n---\nGo.\n");
    const ids: string[] = [];
    for (const name of ["daily", "daily", "daily", "weekly"]) {
      const task = await fx.started(name);
      await fx.settled(task.id, "done");
      ids.push(task.id);
    }
    const [queued, waiting] = ids;
    fx.daemon.ledger.tasks.setStatus(queued as string, "queued");
    fx.daemon.ledger.tasks.setStatus(waiting as string, "waiting");
    const { bots } = (await (await call("GET", "/bots")).json()) as BotsResponse;
    expect(bots.map((bot) => [bot.name, bot.openRuns])).toEqual([
      ["daily", 2],
      ["weekly", 0],
    ]);
  });

  it("answers an empty list and the folder when bots/ is missing", async () => {
    fx = await createBotDaemon();
    const root = join(fx.memory, "bare");
    await mkdir(root);
    await writeFile(fx.daemon.paths.config, `memory:\n  path: ${root}\n`);
    const body = (await (await call("GET", "/bots")).json()) as BotsResponse;
    expect(body).toEqual({ bots: [], folder: join(root, "bots") });
  });
});
