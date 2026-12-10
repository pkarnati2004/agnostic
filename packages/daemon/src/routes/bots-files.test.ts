import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  type ApiErrorBody,
  BOT_TEMPLATE,
  type BotResponse,
  type BotsResponse,
} from "@agnostic/core";
import { afterEach, describe, expect, it } from "vitest";
import { type BotFixture, createBotDaemon } from "../test-bot.js";

const DAILY = "---\nprofile: claude-code\nconnections: [linear]\nmaxRunning: 3\n---\nSay hello.\n";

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

describe("POST /bots", () => {
  it("writes the text as given and answers 201 with the parsed row", async () => {
    fx = await createBotDaemon();
    const response = await call("POST", "/bots", { name: "daily", text: DAILY });
    expect(response.status).toBe(201);
    const { bot } = (await response.json()) as BotResponse;
    expect(bot).toMatchObject({
      name: "daily",
      file: botFile("daily"),
      profile: "claude-code",
      connections: ["linear"],
      instructions: "Say hello.",
      problem: null,
      unknownConnections: ["linear"],
      openRuns: 0,
    });
    expect(bot.limits.maxRunning).toBe(3);
    expect(await readFile(botFile("daily"), "utf8")).toBe(DAILY);
  });

  it("writes the template when there is no text", async () => {
    fx = await createBotDaemon();
    expect((await call("POST", "/bots", { name: "daily" })).status).toBe(201);
    expect(await readFile(botFile("daily"), "utf8")).toBe(BOT_TEMPLATE);
  });

  it("refuses a second bot of the same name with 409 bot-exists, and keeps the first", async () => {
    fx = await createBotDaemon();
    await call("POST", "/bots", { name: "daily", text: DAILY });
    const response = await call("POST", "/bots", { name: "daily" });
    expect(response.status).toBe(409);
    expect((await refusal(response)).code).toBe("bot-exists");
    expect(await readFile(botFile("daily"), "utf8")).toBe(DAILY);
  });

  it("refuses a text that does not parse with 400 bot-file-invalid, and writes nothing", async () => {
    fx = await createBotDaemon();
    const badKey = await call("POST", "/bots", { name: "daily", text: "---\nmax: 1\n---\nGo.\n" });
    expect(badKey.status).toBe(400);
    const error = await refusal(badKey);
    expect(error.code).toBe("bot-file-invalid");
    expect(error.message).toContain("max");
    const plain = await call("POST", "/bots", { name: "daily", text: "# Daily\nGo.\n" });
    expect((await refusal(plain)).hint).toBe(
      "Start the file with a --- line and put the settings below it.",
    );
    const empty = await call("POST", "/bots", { name: "daily", text: "" });
    expect(empty.status).toBe(400);
    expect(await refusal(empty)).toMatchObject({
      code: "bot-file-invalid",
      hint: "Start the file with a --- line and put the settings below it.",
    });
    const { bots } = (await (await call("GET", "/bots")).json()) as BotsResponse;
    expect(bots).toEqual([]);
  });
});

describe("GET /bots", () => {
  it("lists every file, a bad one as a row with its problem, and names the folder", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", DAILY);
    await fx.writeBot("broken", "---\nmaxRunning: two\n---\nGo.\n");
    await fx.writeBot("-odd", "---\n---\nGo.\n");
    const response = await call("GET", "/bots");
    expect(response.status).toBe(200);
    const body = (await response.json()) as BotsResponse;
    expect(body.folder).toBe(join(fx.memory, "bots"));
    expect(body.bots.map((bot) => [bot.name, bot.problem === null])).toEqual([
      ["-odd", false],
      ["broken", false],
      ["daily", true],
    ]);
    const broken = body.bots.find((bot) => bot.name === "broken");
    expect(broken?.problem?.startsWith(botFile("broken"))).toBe(true);
    expect(broken?.problem).toContain("maxRunning");
  });

  it("counts a bot's open runs", async () => {
    fx = await createBotDaemon({ env: { BOT_SLEEP: "30" } });
    await fx.writeBot("daily", "---\nprofile: claude-code\n---\nGo.\n");
    const task = await fx.started("daily");
    const { bots } = (await (await call("GET", "/bots")).json()) as BotsResponse;
    expect(bots[0]?.openRuns).toBe(1);
    await call("POST", `/tasks/${task.id}/stop`);
    await fx.settled(task.id, "stopped");
  });

  it("answers an empty list when the bots folder does not exist yet", async () => {
    fx = await createBotDaemon();
    await writeFile(fx.daemon.paths.config, `memory:\n  path: ${join(fx.memory, "new")}\n`);
    const body = (await (await call("GET", "/bots")).json()) as BotsResponse;
    expect(body.bots).toEqual([]);
  });
});

describe("GET /bots/:name", () => {
  it("answers the row of a good file", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", DAILY);
    const response = await call("GET", "/bots/daily");
    expect(response.status).toBe(200);
    expect(((await response.json()) as BotResponse).bot.instructions).toBe("Say hello.");
  });

  it("answers 400 bot-file-invalid for a file that does not parse, and 404 for none", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("broken", "---\nmaxRunning: two\n---\nGo.\n");
    expect((await refusal(await call("GET", "/bots/broken"))).code).toBe("bot-file-invalid");
    const missing = await call("GET", "/bots/nope");
    expect(missing.status).toBe(404);
    expect((await refusal(missing)).code).toBe("bot-not-found");
  });

  it("answers 400 request-invalid for a name that cannot be a bot's", async () => {
    fx = await createBotDaemon();
    for (const method of ["GET", "DELETE"]) {
      const response = await call(method, "/bots/-bad");
      expect(response.status).toBe(400);
      expect((await refusal(response)).code).toBe("request-invalid");
    }
  });
});

describe("DELETE /bots/:name", () => {
  it("deletes the file and answers the bot; a second delete is 404", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", DAILY);
    const response = await call("DELETE", "/bots/daily");
    expect(response.status).toBe(200);
    expect(((await response.json()) as BotResponse).bot.name).toBe("daily");
    await expect(readFile(botFile("daily"), "utf8")).rejects.toThrow();
    const again = await call("DELETE", "/bots/daily");
    expect(again.status).toBe(404);
    expect((await refusal(again)).code).toBe("bot-not-found");
  });

  it("deletes a file that does not parse, answering its problem", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("broken", "no fence\n");
    const { bot } = (await (await call("DELETE", "/bots/broken")).json()) as BotResponse;
    expect(bot.problem).toContain(botFile("broken"));
  });
});

describe("with no memory folder set", () => {
  it("refuses every bot route with 409 memory-not-set and the init hint", async () => {
    fx = await createBotDaemon({ memory: false });
    const calls: [string, string, unknown?][] = [
      ["GET", "/bots"],
      ["POST", "/bots", { name: "daily" }],
      ["GET", "/bots/daily"],
      ["DELETE", "/bots/daily"],
    ];
    for (const [method, path, body] of calls) {
      const response = await call(method, path, body);
      expect(response.status, `${method} ${path}`).toBe(409);
      const error = await refusal(response);
      expect(error.code).toBe("memory-not-set");
      expect(error.hint).toContain("agn memory init [path]");
    }
  });
});
