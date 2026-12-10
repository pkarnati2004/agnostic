import { CoreError, EVERY_MAX_MS, EVERY_MIN_MS } from "@agnostic/core/browser";
import { describe, expect, it } from "vitest";
import { blankScheduleForm, type ScheduleForm, scheduleRequest } from "./schedule-request";

const form = (over: Partial<ScheduleForm>): ScheduleForm => ({
  ...blankScheduleForm("daily"),
  ...over,
});

function codeOf(over: Partial<ScheduleForm>): string {
  try {
    scheduleRequest(form(over));
  } catch (cause) {
    if (cause instanceof CoreError) {
      return cause.code;
    }
    throw cause;
  }
  throw new Error("scheduleRequest did not refuse");
}

describe("scheduleRequest daily", () => {
  it("sends the full week when all seven days are checked", () => {
    const body = scheduleRequest(form({ time: "08:30" }));
    expect(body).toEqual({
      bot: "daily",
      trigger: {
        kind: "daily",
        time: "08:30",
        weekdays: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
      },
    });
  });

  it("sends one weekday as a one-day list", () => {
    const body = scheduleRequest(form({ time: "08:30", weekdays: ["wed"] }));
    expect(body.trigger).toEqual({ kind: "daily", time: "08:30", weekdays: ["wed"] });
  });

  it("sends catchUp only when it is true", () => {
    expect(scheduleRequest(form({ time: "08:30", catchUp: false }))).not.toHaveProperty("catchUp");
    expect(scheduleRequest(form({ time: "08:30", catchUp: true })).catchUp).toBe(true);
  });

  it("accepts the first and last minute of the day", () => {
    expect(scheduleRequest(form({ time: "00:00" })).trigger).toMatchObject({ time: "00:00" });
    expect(scheduleRequest(form({ time: "23:59" })).trigger).toMatchObject({ time: "23:59" });
  });

  it("refuses 24:00 and a blank time", () => {
    expect(codeOf({ time: "24:00" })).toBe("schedule-trigger-invalid");
    expect(codeOf({ time: "  " })).toBe("schedule-trigger-invalid");
  });

  it("trims the time", () => {
    expect(scheduleRequest(form({ time: " 08:30 " })).trigger).toMatchObject({ time: "08:30" });
  });
});

describe("scheduleRequest every", () => {
  it("accepts the shortest and the longest interval", () => {
    const shortest = scheduleRequest(form({ kind: "every", every: "1", everyUnit: "m" }));
    const longest = scheduleRequest(form({ kind: "every", every: "24", everyUnit: "h" }));
    expect(shortest.trigger).toEqual({ kind: "every", everyMs: EVERY_MIN_MS });
    expect(longest.trigger).toEqual({ kind: "every", everyMs: EVERY_MAX_MS });
  });

  it("accepts the longest interval written in minutes", () => {
    const body = scheduleRequest(form({ kind: "every", every: "1440", everyUnit: "m" }));
    expect(body.trigger).toEqual({ kind: "every", everyMs: EVERY_MAX_MS });
  });

  it("refuses one step outside each bound", () => {
    expect(codeOf({ kind: "every", every: "0", everyUnit: "m" })).toBe("schedule-trigger-invalid");
    expect(codeOf({ kind: "every", every: "1441", everyUnit: "m" })).toBe(
      "schedule-trigger-invalid",
    );
    expect(codeOf({ kind: "every", every: "25", everyUnit: "h" })).toBe("schedule-trigger-invalid");
  });

  it("refuses a blank or non-numeric count", () => {
    expect(codeOf({ kind: "every", every: "" })).toBe("schedule-trigger-invalid");
    expect(codeOf({ kind: "every", every: "soon" })).toBe("schedule-trigger-invalid");
  });
});

describe("scheduleRequest watch", () => {
  it("reads Quiet and Gap when they are given", () => {
    const body = scheduleRequest(
      form({ kind: "watch", watch: " /Users/me/inbox ", quiet: "10s", gap: "2m" }),
    );
    expect(body.trigger).toEqual({
      kind: "watch",
      path: "/Users/me/inbox",
      quietMs: 10_000,
      gapMs: 120_000,
    });
  });

  it("takes the default for the one left blank", () => {
    const body = scheduleRequest(form({ kind: "watch", watch: "/a", quiet: "  ", gap: "1m" }));
    expect(body.trigger).toMatchObject({ quietMs: 30_000, gapMs: 60_000 });
  });

  it("refuses a blank folder", () => {
    expect(codeOf({ kind: "watch", watch: "" })).toBe("schedule-trigger-invalid");
  });
});

describe("scheduleRequest repo and prompt", () => {
  it("leaves repo out for null and sends the id otherwise", () => {
    expect(scheduleRequest(form({ time: "08:30", repo: null }))).not.toHaveProperty("repo");
    expect(scheduleRequest(form({ time: "08:30", repo: "repo1" })).repo).toBe("repo1");
  });

  it("trims the prompt and leaves a blank one out", () => {
    expect(scheduleRequest(form({ time: "08:30", prompt: "  go  " })).prompt).toBe("go");
    expect(scheduleRequest(form({ time: "08:30", prompt: "" }))).not.toHaveProperty("prompt");
  });
});
