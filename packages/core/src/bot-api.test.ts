import { describe, expect, it } from "vitest";
import {
  type AddBotRequest,
  AddBotRequestSchema,
  BotEditRequestSchema,
  RunBotRequestSchema,
  type RunRecord,
  RunRecordSchema,
} from "./bot-api.js";

const DONE: RunRecord = {
  taskId: "abcdefgh23",
  bot: "daily",
  status: "done",
  needed: [],
  failure: null,
  exitCode: 0,
  sessionId: "fake-bot-1",
  startedAt: "2026-12-10T09:00:00.000Z",
  endedAt: "2026-12-10T09:01:00.000Z",
};
const WAITING: RunRecord = { ...DONE, status: "waiting", needed: ["Bash"] };
const FAILED: RunRecord = {
  ...DONE,
  status: "failed",
  failure: "exit",
  exitCode: 1,
  sessionId: null,
};
const RUNNING: RunRecord = {
  ...DONE,
  status: "running",
  exitCode: null,
  sessionId: null,
  endedAt: null,
};

describe("RunRecordSchema", () => {
  it.each([
    ["done", DONE],
    ["waiting", WAITING],
    ["failed", FAILED],
    ["running", RUNNING],
  ])("reads a %s record", (_status, record) => {
    expect(RunRecordSchema.parse(record)).toEqual(record);
  });

  it("reads a stopped record and each failure kind", () => {
    expect(RunRecordSchema.safeParse({ ...DONE, status: "stopped" }).success).toBe(true);
    for (const failure of ["exit", "error", "timeout", "no-result"]) {
      expect(RunRecordSchema.safeParse({ ...FAILED, failure }).success).toBe(true);
    }
  });

  it("refuses an unknown key", () => {
    expect(RunRecordSchema.safeParse({ ...DONE, extra: 1 }).success).toBe(false);
  });

  it("refuses a bad status or failure", () => {
    expect(RunRecordSchema.safeParse({ ...DONE, status: "queued" }).success).toBe(false);
    expect(RunRecordSchema.safeParse({ ...FAILED, failure: "crash" }).success).toBe(false);
  });

  it("refuses a missing key, a bad task id, a bad timestamp and an empty session id", () => {
    const { needed: _needed, ...withoutNeeded } = DONE;
    expect(RunRecordSchema.safeParse(withoutNeeded).success).toBe(false);
    expect(RunRecordSchema.safeParse({ ...DONE, taskId: "short" }).success).toBe(false);
    expect(RunRecordSchema.safeParse({ ...DONE, startedAt: "yesterday" }).success).toBe(false);
    expect(RunRecordSchema.safeParse({ ...DONE, sessionId: "" }).success).toBe(false);
    expect(RunRecordSchema.safeParse({ ...DONE, bot: "../daily" }).success).toBe(false);
  });
});

describe("AddBotRequestSchema", () => {
  it("takes a name alone or with text", () => {
    const body: AddBotRequest = { name: "daily" };
    expect(AddBotRequestSchema.parse(body)).toEqual(body);
    const withText = { name: "daily", text: "---\n---\nSay hello.\n" };
    expect(AddBotRequestSchema.parse(withText)).toEqual(withText);
    // Empty text passes, so the bot file parser answers it with the fence hint.
    expect(AddBotRequestSchema.parse({ name: "daily", text: "" })).toEqual({
      name: "daily",
      text: "",
    });
  });

  it("refuses a name that is not one path segment and an unknown key", () => {
    expect(AddBotRequestSchema.safeParse({ name: "../daily" }).success).toBe(false);
    expect(AddBotRequestSchema.safeParse({ name: "a/b" }).success).toBe(false);
    expect(AddBotRequestSchema.safeParse({}).success).toBe(false);
    expect(AddBotRequestSchema.safeParse({ name: "daily", from: "x" }).success).toBe(false);
  });
});

describe("BotEditRequestSchema", () => {
  it("takes instructions alone, and every field with a partial limits", () => {
    expect(BotEditRequestSchema.parse({ instructions: "x" })).toEqual({ instructions: "x" });
    const full = {
      profile: "codex",
      connections: ["linear"],
      limits: { maxRunning: 1, allowPush: true },
      instructions: "Review PRs.",
    };
    expect(BotEditRequestSchema.parse(full)).toMatchObject(full);
  });

  it("refuses empty instructions, a negative or fractional maxRunning and an unknown key", () => {
    expect(BotEditRequestSchema.safeParse({ instructions: "" }).success).toBe(false);
    expect(BotEditRequestSchema.safeParse({}).success).toBe(false);
    for (const maxRunning of [-1, 1.5, "2"]) {
      const body = { instructions: "x", limits: { maxRunning } };
      expect(BotEditRequestSchema.safeParse(body).success, String(maxRunning)).toBe(false);
    }
    expect(BotEditRequestSchema.safeParse({ instructions: "x", name: "a" }).success).toBe(false);
    const stray = { instructions: "x", limits: { allowAll: true } };
    expect(BotEditRequestSchema.safeParse(stray).success).toBe(false);
  });

  it("refuses an empty profile and a connection name that is not one", () => {
    expect(BotEditRequestSchema.safeParse({ instructions: "x", profile: "" }).success).toBe(false);
    const bad = { instructions: "x", connections: ["../x"] };
    expect(BotEditRequestSchema.safeParse(bad).success).toBe(false);
  });
});

describe("AddBotRequestSchema with edit", () => {
  it("takes edit in place of text, and refuses both", () => {
    const body = { name: "daily", edit: { instructions: "x" } };
    expect(AddBotRequestSchema.parse(body)).toEqual(body);
    const both = { name: "daily", text: "---\n---\nx\n", edit: { instructions: "x" } };
    const parsed = AddBotRequestSchema.safeParse(both);
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.message).toBe("text and edit cannot both be given");
  });
});

describe("RunBotRequestSchema", () => {
  it("takes an empty body and a full one", () => {
    expect(RunBotRequestSchema.parse({})).toEqual({});
    const full = {
      prompt: "hello",
      repo: "abcdefgh23",
      attach: true,
      permissionMode: "edits",
      ignoreBudget: true,
      skipTests: false,
    };
    expect(RunBotRequestSchema.parse(full)).toEqual(full);
  });

  it("refuses an unknown mode, an unknown key and a profile override", () => {
    expect(RunBotRequestSchema.safeParse({ permissionMode: "yolo" }).success).toBe(false);
    expect(RunBotRequestSchema.safeParse({ profile: "codex" }).success).toBe(false);
    expect(RunBotRequestSchema.safeParse({ allowPush: true }).success).toBe(false);
  });

  it("refuses an empty prompt, a bad repo id and non-boolean flags", () => {
    expect(RunBotRequestSchema.safeParse({ prompt: "" }).success).toBe(false);
    expect(RunBotRequestSchema.safeParse({ repo: "nope" }).success).toBe(false);
    expect(RunBotRequestSchema.safeParse({ attach: "yes" }).success).toBe(false);
    expect(RunBotRequestSchema.safeParse({ ignoreBudget: 1 }).success).toBe(false);
    expect(RunBotRequestSchema.safeParse({ skipTests: "no" }).success).toBe(false);
  });
});
