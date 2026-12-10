import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Task } from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DaemonContext } from "./app.js";
import { botPromptInput } from "./bot-prompt.js";
import { createTestDaemon, type TestDaemon } from "./test-daemon.js";

let daemon: TestDaemon;
let memory: string;
let ctx: DaemonContext;
let warned: { msg: string; fields: unknown }[];

beforeEach(async () => {
  daemon = await createTestDaemon();
  memory = await mkdtemp(join(tmpdir(), "agn-memory-"));
  await mkdir(join(memory, "bots"));
  await writeFile(daemon.paths.config, `memory:\n  path: ${memory}\n`, "utf8");
  warned = [];
  const log = { warn: (msg: string, fields: unknown) => warned.push({ msg, fields }) };
  ctx = { paths: daemon.paths, log } as unknown as DaemonContext;
});

afterEach(async () => {
  await daemon.close();
  await rm(memory, { recursive: true, force: true });
});

const task = (bot: string | null) => ({ id: "aaaaaaaaaa", bot }) as Task;

describe("botPromptInput", () => {
  it("answers null for a task that is not a bot run", async () => {
    expect(await botPromptInput(ctx, task(null))).toBeNull();
    expect(warned).toEqual([]);
  });

  it("reads the instructions and turns the limits into rules", async () => {
    await writeFile(join(memory, "bots", "daily.md"), "---\nallowPush: true\n---\nSay hi.\n");
    expect(await botPromptInput(ctx, task("daily"))).toEqual({
      name: "daily",
      instructions: "Say hi.",
      rules: ["Do not open a pull request."],
    });
    await writeFile(
      join(memory, "bots", "daily.md"),
      "---\nallowPush: true\nallowPr: true\n---\nHi.\n",
    );
    expect((await botPromptInput(ctx, task("daily")))?.rules).toEqual([]);
  });

  it.each([
    ["", ["Do not push or open a pull request."]],
    ["allowPush: true", ["Do not open a pull request."]],
    ["allowPr: true", ["Do not push."]],
    ["allowPush: true\nallowPr: true", []],
  ])("turns %j into the rules %j", async (front, rules) => {
    await writeFile(join(memory, "bots", "daily.md"), `---\n${front}\n---\nHi.\n`);
    expect((await botPromptInput(ctx, task("daily")))?.rules).toEqual(rules);
  });

  it("keeps the body as the bot file parsed it, a ## line and an indent included", async () => {
    const body = "Step one.\n\n## Notes\n\n  keep this indent";
    await writeFile(join(memory, "bots", "daily.md"), `---\n---\n\n${body}\n\n`);
    expect((await botPromptInput(ctx, task("daily")))?.instructions).toBe(body);
  });

  it("answers null and logs bot file missing when no memory folder is set", async () => {
    await writeFile(daemon.paths.config, "", "utf8");
    expect(await botPromptInput(ctx, task("daily"))).toBeNull();
    expect(warned).toEqual([
      { msg: "bot file missing", fields: expect.objectContaining({ code: "memory-not-set" }) },
    ]);
  });

  it("throws a file that is there and invalid, so a launch does not run without its rules", async () => {
    await writeFile(join(memory, "bots", "daily.md"), "---\npermission_mode: full\n---\nHi.\n");
    await expect(botPromptInput(ctx, task("daily"))).rejects.toMatchObject({
      code: "bot-file-invalid",
    });
    expect(warned).toEqual([]);
  });

  it("answers null and logs bot file missing when the file is gone", async () => {
    expect(await botPromptInput(ctx, task("gone"))).toBeNull();
    expect(warned).toEqual([
      {
        msg: "bot file missing",
        fields: expect.objectContaining({ bot: "gone", code: "bot-not-found" }),
      },
    ]);
  });
});
