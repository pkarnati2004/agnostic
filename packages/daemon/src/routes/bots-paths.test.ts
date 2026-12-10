import { mkdir, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ApiErrorBody, BotsResponse } from "@agnostic/core";
import { afterEach, describe, expect, it } from "vitest";
import { type BotFixture, createBotDaemon } from "../test-bot.js";

// The paths a bot name or file can take that are not a plain `bots/<name>.md`.

const DAILY = "---\nprofile: claude-code\n---\nSay hello.\n";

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

async function list(): Promise<BotsResponse> {
  return (await (await call("GET", "/bots")).json()) as BotsResponse;
}

describe("a bot name that is not one path segment", () => {
  it("is refused by POST /bots with 400, and nothing is written", async () => {
    fx = await createBotDaemon();
    const before = (await readdir(fx.memory)).sort();
    for (const name of ["../x", "a/b"]) {
      const response = await call("POST", "/bots", { name, text: DAILY });
      expect(response.status, name).toBe(400);
    }
    expect((await readdir(fx.memory)).sort()).toEqual(before);
    expect(await readdir(join(fx.memory, "bots"))).toEqual([]);
  });

  it("is refused by GET /bots/:name with 400", async () => {
    fx = await createBotDaemon();
    const response = await call("GET", "/bots/..%2Fx");
    expect(response.status).toBe(400);
    expect((await refusal(response)).code).toBe("request-invalid");
  });
});

describe("GET /bots with files that are not plain bot files", () => {
  it("lists a file whose name is not a bot name as a row with its problem", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("-bad", DAILY);
    await fx.writeBot("my bot", DAILY);
    const { bots } = await list();
    expect(bots.map((bot) => bot.name)).toEqual(["-bad", "my bot"]);
    for (const bot of bots) {
      expect(bot.problem).toContain("is not a bot name");
    }
  });

  it("lists a symbolic link to a bot file, and skips a dangling one", async () => {
    fx = await createBotDaemon();
    const target = join(fx.memory, "daily-source.md");
    await writeFile(target, DAILY);
    await symlink(target, join(fx.memory, "bots", "daily.md"));
    await symlink(join(fx.memory, "gone.md"), join(fx.memory, "bots", "gone.md"));
    const { bots } = await list();
    expect(bots.map((bot) => [bot.name, bot.problem])).toEqual([["daily", null]]);
  });
});

describe("bot file errors that are not the bot's", () => {
  it("answers a bots path that is a regular file with a non-409 error, not bot-exists", async () => {
    fx = await createBotDaemon();
    await rm(join(fx.memory, "bots"), { recursive: true });
    await writeFile(join(fx.memory, "bots"), "not a folder\n");
    const response = await call("POST", "/bots", { name: "daily", text: DAILY });
    expect(response.status).not.toBe(409);
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect((await refusal(response)).code).not.toBe("bot-exists");
    expect(await readFile(join(fx.memory, "bots"), "utf8")).toBe("not a folder\n");
  });

  it("refuses DELETE of a <name>.md that is a folder with 400 bot-file-invalid", async () => {
    fx = await createBotDaemon();
    await mkdir(join(fx.memory, "bots", "daily.md"));
    const response = await call("DELETE", "/bots/daily");
    expect(response.status).toBe(400);
    expect((await refusal(response)).code).toBe("bot-file-invalid");
    expect(await readdir(join(fx.memory, "bots"))).toEqual(["daily.md"]);
  });

  it("refuses GET of a <name>.md that is a folder with 400 bot-file-invalid", async () => {
    fx = await createBotDaemon();
    await mkdir(join(fx.memory, "bots", "daily.md"));
    const response = await call("GET", "/bots/daily");
    expect(response.status).toBe(400);
    expect((await refusal(response)).code).toBe("bot-file-invalid");
  });
});
