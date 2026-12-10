import { LimitsSchema } from "@agnostic/core";
import { describe, expect, it } from "vitest";
import { bot } from "../settings/connection-fixture";
import { blankBotForm, editRequest, formFromBot, isDirty } from "./bot-form-state";

const DAILY = {
  ...bot("daily", ["linear", "files"]),
  profile: "codex",
  limits: {
    repos: ["r1"],
    maxRunning: 1,
    permissionMode: "edits" as const,
    allowIgnoreBudget: true,
    allowSkipTests: false,
    allowPush: true,
    allowPr: false,
  },
};

describe("editRequest", () => {
  it("round-trips a bot's fields, every key included", () => {
    expect(editRequest(formFromBot(DAILY))).toEqual({
      body: {
        profile: DAILY.profile,
        connections: DAILY.connections,
        limits: DAILY.limits,
        instructions: DAILY.instructions,
      },
    });
  });

  it("refuses a Max running that is not a whole number of 0 or more", () => {
    for (const maxRunning of ["x", "-1", "1.5", ""]) {
      expect(editRequest({ ...formFromBot(DAILY), maxRunning })).toHaveProperty("problem");
    }
    const zero = editRequest({ ...formFromBot(DAILY), maxRunning: "0" });
    expect("body" in zero && zero.body.limits?.maxRunning).toBe(0);
  });

  it("refuses empty or blank instructions before anything is sent", () => {
    expect(editRequest({ ...formFromBot(DAILY), instructions: "" })).toHaveProperty("problem");
    expect(editRequest({ ...formFromBot(DAILY), instructions: " \n " })).toHaveProperty("problem");
  });
});

describe("isDirty", () => {
  it("is false right after the form is read, and true after one change", () => {
    const form = formFromBot(DAILY);
    expect(isDirty(form, DAILY)).toBe(false);
    expect(isDirty({ ...form, allowPr: true }, DAILY)).toBe(true);
    expect(isDirty({ ...form, instructions: "Do the other thing." }, DAILY)).toBe(true);
  });

  it("does not count the order boxes were checked in as a change", () => {
    const form = formFromBot(DAILY);
    expect(isDirty({ ...form, connections: ["files", "linear"] }, DAILY)).toBe(false);
  });
});

describe("blankBotForm", () => {
  it("starts at the defaults the daemon fills for an absent key", () => {
    const form = blankBotForm();
    expect(form.profile).toBe("recommended");
    expect(form.connections).toEqual([]);
    const request = editRequest({ ...form, instructions: "x" });
    expect("body" in request && request.body.limits).toEqual(LimitsSchema.parse({}));
  });
});
