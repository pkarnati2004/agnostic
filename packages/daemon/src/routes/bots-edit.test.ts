import { readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ApiErrorBody, BotResponse, BotsResponse } from "@agnostic/core";
import { afterEach, describe, expect, it } from "vitest";
import { type BotFixture, createBotDaemon } from "../test-bot.js";

const DAILY = "---\nprofile: claude-code # who runs it\nmaxRunning: 3\n---\nSay hello.\n";

const DEFAULTS = [
  "---",
  "profile: recommended",
  "connections: []",
  "repos: all",
  "maxRunning: 2",
  "permissionMode: default",
  "allowIgnoreBudget: false",
  "allowSkipTests: false",
  "allowPush: false",
  "allowPr: false",
  "---",
  "x",
  "",
].join("\n");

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

async function refusal(response: Response): Promise<ApiErrorBody["error"]> {
  return ((await response.json()) as ApiErrorBody).error;
}

function botFile(name: string): string {
  return join(fx.memory, "bots", `${name}.md`);
}

describe("PUT /bots/:name", () => {
  it("writes every front-matter key at its default and answers the row", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", DAILY);
    const response = await call("PUT", "/bots/daily", { instructions: "x" });
    expect(response.status).toBe(200);
    const { bot } = (await response.json()) as BotResponse;
    expect(bot).toMatchObject({
      name: "daily",
      file: botFile("daily"),
      profile: "recommended",
      connections: [],
      instructions: "x",
      problem: null,
    });
    expect(bot.limits.maxRunning).toBe(2);
    expect(await readFile(botFile("daily"), "utf8")).toBe(DEFAULTS);
  });

  it("writes the given fields, which the file and GET /bots/:name read back", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", DAILY);
    const edit = {
      profile: "codex",
      limits: { maxRunning: 1, allowPush: true },
      connections: ["linear"],
      instructions: "Review the open PRs.\n\nWrite a summary.",
    };
    expect((await call("PUT", "/bots/daily", edit)).status).toBe(200);
    const { bot } = (await (await call("GET", "/bots/daily")).json()) as BotResponse;
    expect(bot).toMatchObject({
      profile: "codex",
      connections: ["linear"],
      instructions: edit.instructions,
      unknownConnections: ["linear"],
    });
    expect(bot.limits).toEqual({
      repos: "all",
      maxRunning: 1,
      permissionMode: "default",
      allowIgnoreBudget: false,
      allowSkipTests: false,
      allowPush: true,
      allowPr: false,
    });
  });

  it("drops the file's YAML comments", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", DAILY);
    await call("PUT", "/bots/daily", { profile: "claude-code", instructions: "x" });
    const text = await readFile(botFile("daily"), "utf8");
    expect(text).toContain("profile: claude-code\n");
    expect(text).not.toContain("#");
  });

  it("refuses a body the schema refuses with 400 and leaves the file byte-equal", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", DAILY);
    for (const body of [{ instructions: "" }, { instructions: "x", limits: { maxRunning: -1 } }]) {
      const response = await call("PUT", "/bots/daily", body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect((await refusal(response)).code).toBe("request-invalid");
    }
    expect(await readFile(botFile("daily"), "utf8")).toBe(DAILY);
  });

  it("refuses instructions of only blank lines with bot-file-invalid, writing nothing", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", DAILY);
    const response = await call("PUT", "/bots/daily", { instructions: "\n  \n" });
    expect(response.status).toBe(400);
    expect((await refusal(response)).code).toBe("bot-file-invalid");
    expect(await readFile(botFile("daily"), "utf8")).toBe(DAILY);
    expect(await readdir(join(fx.memory, "bots"))).toEqual(["daily.md"]);
  });

  it("answers 404 bot-not-found for a name with no file, and creates none", async () => {
    fx = await createBotDaemon();
    const response = await call("PUT", "/bots/nope", { instructions: "x" });
    expect(response.status).toBe(404);
    expect((await refusal(response)).code).toBe("bot-not-found");
    expect(await readdir(join(fx.memory, "bots"))).toEqual([]);
  });

  it("lists no temp file a crash between write and rename would leave", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", DAILY);
    await writeFile(join(fx.memory, "bots", ".daily.md.4242.tmp"), "---\n---\nhalf", "utf8");
    const { bots } = (await (await call("GET", "/bots")).json()) as BotsResponse;
    expect(bots.map((bot) => bot.name)).toEqual(["daily"]);
    expect((await call("PUT", "/bots/daily", { instructions: "x" })).status).toBe(200);
    expect(await readFile(botFile("daily"), "utf8")).toBe(DEFAULTS);
  });

  it("writes through a symlinked bot file, so the link stays", async () => {
    fx = await createBotDaemon();
    const real = join(fx.memory, "inbox", "daily-real.md");
    await writeFile(real, DAILY, "utf8");
    await symlink(real, botFile("daily"));
    expect((await call("PUT", "/bots/daily", { instructions: "x" })).status).toBe(200);
    expect(await readFile(real, "utf8")).toBe(DEFAULTS);
    const { bot } = (await (await call("GET", "/bots/daily")).json()) as BotResponse;
    expect(bot.instructions).toBe("x");
  });

  it("answers 409 memory-not-set when no folder is set", async () => {
    fx = await createBotDaemon({ memory: false });
    const response = await call("PUT", "/bots/daily", { instructions: "x" });
    expect(response.status).toBe(409);
    expect((await refusal(response)).code).toBe("memory-not-set");
  });
});

describe("POST /bots with edit", () => {
  it("creates the composed file", async () => {
    fx = await createBotDaemon();
    const response = await call("POST", "/bots", { name: "daily", edit: { instructions: "x" } });
    expect(response.status).toBe(201);
    expect(((await response.json()) as BotResponse).bot.profile).toBe("recommended");
    expect(await readFile(botFile("daily"), "utf8")).toBe(DEFAULTS);
  });

  it("refuses text and edit together with 400 request-invalid, writing nothing", async () => {
    fx = await createBotDaemon();
    const body = { name: "daily", text: DAILY, edit: { instructions: "x" } };
    const response = await call("POST", "/bots", body);
    expect(response.status).toBe(400);
    expect((await refusal(response)).code).toBe("request-invalid");
    expect(await readdir(join(fx.memory, "bots"))).toEqual([]);
  });
});
