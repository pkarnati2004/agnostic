import { chmod, lstat, readdir, readFile, stat, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ApiErrorBody, BotResponse } from "@agnostic/core";
import { afterEach, describe, expect, it } from "vitest";
import { type BotFixture, createBotDaemon } from "../test-bot.js";

const DAILY = "---\nprofile: claude-code\nmaxRunning: 3\n---\nSay hello.\n";

let fx: BotFixture;

afterEach(() => fx.close());

function put(name: string, body: unknown): Promise<Response> {
  return fx.daemon.request(`/bots/${name}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function botFile(name: string): string {
  return join(fx.memory, "bots", `${name}.md`);
}

describe("PUT /bots/:name edges", () => {
  it("round-trips every key through GET /bots/:name", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", DAILY);
    const limits = {
      repos: "all" as const,
      maxRunning: 4,
      permissionMode: "default" as const,
      allowIgnoreBudget: true,
      allowSkipTests: true,
      allowPush: true,
      allowPr: true,
    };
    const edit = { profile: "codex", connections: ["a", "b"], limits, instructions: "Do it." };
    const written = (await (await put("daily", edit)).json()) as BotResponse;
    const read = (await (await fx.daemon.request("/bots/daily")).json()) as BotResponse;
    expect(read.bot).toEqual(written.bot);
    expect(read.bot).toMatchObject({
      profile: "codex",
      connections: ["a", "b"],
      limits,
      instructions: "Do it.",
    });
  });

  it("refuses an unknown key and a bad profile type with 400, the file byte-equal", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", DAILY);
    const bodies = [
      { instructions: "x", surprise: 1 },
      { instructions: "x", profile: 7 },
      { instructions: "x", limits: { nope: true } },
      { instructions: "x", connections: "linear" },
    ];
    for (const body of bodies) {
      const response = await put("daily", body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(((await response.json()) as ApiErrorBody).error.code).toBe("request-invalid");
    }
    expect(await readFile(botFile("daily"), "utf8")).toBe(DAILY);
  });

  it("keeps a symlinked bot file a link and changes its target", async () => {
    fx = await createBotDaemon();
    const real = join(fx.memory, "inbox", "real.md");
    await writeFile(real, DAILY, "utf8");
    await symlink(real, botFile("daily"));
    expect((await put("daily", { instructions: "changed" })).status).toBe(200);
    expect((await lstat(botFile("daily"))).isSymbolicLink()).toBe(true);
    expect(await readFile(real, "utf8")).toContain("changed");
    expect(await readdir(join(fx.memory, "inbox"))).toEqual(["real.md"]);
  });

  it("keeps the file mode and leaves no temp file after success", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", DAILY);
    await chmod(botFile("daily"), 0o640);
    expect((await put("daily", { instructions: "x" })).status).toBe(200);
    expect((await stat(botFile("daily"))).mode & 0o777).toBe(0o640);
    expect(await readdir(join(fx.memory, "bots"))).toEqual(["daily.md"]);
  });

  it("leaves the file and no temp file when the write fails", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", DAILY);
    const folder = join(fx.memory, "bots");
    await chmod(folder, 0o500);
    try {
      const response = await put("daily", { instructions: "x" });
      expect(response.status).toBeGreaterThanOrEqual(500);
    } finally {
      await chmod(folder, 0o700);
    }
    expect(await readFile(botFile("daily"), "utf8")).toBe(DAILY);
    expect(await readdir(folder)).toEqual(["daily.md"]);
  });

  it("takes two saves of one bot started together, leaving one body and no temp file", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", DAILY);
    const [first, second] = await Promise.all([
      put("daily", { instructions: "first" }),
      put("daily", { instructions: "second" }),
    ]);
    expect([first.status, second.status]).toEqual([200, 200]);
    const text = await readFile(botFile("daily"), "utf8");
    expect(text.endsWith("first\n") || text.endsWith("second\n"), text).toBe(true);
    expect(await readdir(join(fx.memory, "bots"))).toEqual(["daily.md"]);
  });

  it("answers bot-not-found 404 for a bot that does not exist", async () => {
    fx = await createBotDaemon();
    const response = await put("ghost", { instructions: "x" });
    expect(response.status).toBe(404);
    expect(((await response.json()) as ApiErrorBody).error.code).toBe("bot-not-found");
  });
});
