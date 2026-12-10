import type { BotRow } from "@agnostic/core";
import { describe, expect, it } from "vitest";
import { bot } from "../settings/connection-fixture";
import { type BotForm, editRequest, formFromBot, isDirty } from "./bot-form-state";

const ROW: BotRow = {
  ...bot("daily", ["linear", "files"]),
  profile: "codex",
  limits: {
    repos: ["r1", "r2"],
    maxRunning: 3,
    permissionMode: "full",
    allowIgnoreBudget: true,
    allowSkipTests: true,
    allowPush: true,
    allowPr: true,
  },
};

describe("formFromBot and editRequest", () => {
  it("round-trips every key, a repo list and connections included", () => {
    const request = editRequest(formFromBot(ROW));
    expect(request).toEqual({
      body: {
        profile: "codex",
        connections: ["linear", "files"],
        limits: ROW.limits,
        instructions: ROW.instructions,
      },
    });
    expect("body" in request && Object.keys(request.body.limits ?? {})).toHaveLength(7);
  });

  it("round-trips repos: all", () => {
    const row = { ...ROW, limits: { ...ROW.limits, repos: "all" as const } };
    const request = editRequest(formFromBot(row));
    expect("body" in request && request.body.limits?.repos).toBe("all");
  });

  it("copies the lists, so editing the form never edits the row", () => {
    const form = formFromBot(ROW);
    form.connections.push("extra");
    expect(ROW.connections).toEqual(["linear", "files"]);
  });

  it("reads the instructions as typed, whitespace around them kept", () => {
    const request = editRequest({ ...formFromBot(ROW), instructions: "  keep me\n" });
    expect("body" in request && request.body.instructions).toBe("  keep me\n");
  });

  it("trims the Max running text before it reads it", () => {
    const request = editRequest({ ...formFromBot(ROW), maxRunning: " 4 " });
    expect("body" in request && request.body.limits?.maxRunning).toBe(4);
  });
});

describe("isDirty, field by field", () => {
  const changes: [string, Partial<BotForm>][] = [
    ["profile", { profile: "claude-code" }],
    ["connections", { connections: ["linear"] }],
    ["repos", { repos: "all" }],
    ["maxRunning", { maxRunning: "4" }],
    ["permissionMode", { permissionMode: "default" }],
    ["allowIgnoreBudget", { allowIgnoreBudget: false }],
    ["allowSkipTests", { allowSkipTests: false }],
    ["allowPush", { allowPush: false }],
    ["allowPr", { allowPr: false }],
    ["instructions", { instructions: "Other." }],
  ];

  it.each(changes)("is true after %s changes", (_key, change) => {
    expect(isDirty({ ...formFromBot(ROW), ...change }, ROW)).toBe(true);
  });

  it("is false again once a changed field is put back", () => {
    const form = formFromBot(ROW);
    const changed = { ...form, maxRunning: "9", allowPush: false };
    expect(isDirty(changed, ROW)).toBe(true);
    expect(isDirty({ ...changed, maxRunning: "3", allowPush: true }, ROW)).toBe(false);
  });

  it("does not count the order of the repo boxes", () => {
    expect(isDirty({ ...formFromBot(ROW), repos: ["r2", "r1"] }, ROW)).toBe(false);
  });
});
