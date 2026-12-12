import { CoreError } from "@agnostic/core/browser";
import { describe, expect, it } from "vitest";
import { blankScheduleForm, type ScheduleForm, scheduleRequest } from "./schedule-request";

const form = (over: Partial<ScheduleForm>): ScheduleForm => ({
  ...blankScheduleForm("daily"),
  ...over,
});

function refusal(over: Partial<ScheduleForm>): CoreError {
  try {
    scheduleRequest(form(over));
  } catch (cause) {
    if (cause instanceof CoreError) {
      return cause;
    }
    throw cause;
  }
  throw new Error("scheduleRequest did not refuse");
}

describe("scheduleRequest", () => {
  it("builds a daily trigger with the days checked and catch up", () => {
    const body = scheduleRequest(
      form({ kind: "daily", time: "08:30", weekdays: ["mon", "tue"], catchUp: true }),
    );
    expect(body).toEqual({
      bot: "daily",
      trigger: { kind: "daily", time: "08:30", weekdays: ["mon", "tue"] },
      catchUp: true,
    });
  });

  it("writes the days in the week's order, whatever order they were checked in", () => {
    const body = scheduleRequest(form({ kind: "daily", time: "08:30", weekdays: ["fri", "mon"] }));
    expect(body.trigger).toEqual({ kind: "daily", time: "08:30", weekdays: ["mon", "fri"] });
  });

  it("reads an interval with its unit", () => {
    const body = scheduleRequest(form({ kind: "every", every: "90", everyUnit: "m" }));
    expect(body).toEqual({ bot: "daily", trigger: { kind: "every", everyMs: 5_400_000 } });
  });

  it("fills the watch defaults when Quiet and Gap are blank", () => {
    const body = scheduleRequest(form({ kind: "watch", watch: "/Users/me/inbox" }));
    expect(body.trigger).toEqual({
      kind: "watch",
      path: "/Users/me/inbox",
      quietMs: 30_000,
      gapMs: 300_000,
    });
  });

  it("refuses a time that is not HH:MM, in the CLI's words", () => {
    const error = refusal({ kind: "daily", time: "8:30" });
    expect(error.code).toBe("schedule-trigger-invalid");
    expect(error.message).toBe("--daily 8:30 is not a time");
    expect(error.hint).toBe("Write the time as HH:MM, as in 08:30.");
  });

  it("refuses a relative watch path in the daemon's words", () => {
    const error = refusal({ kind: "watch", watch: "inbox" });
    expect(error.code).toBe("schedule-watch-path-invalid");
    expect(error.message).toBe("watch path inbox is not absolute");
  });

  it("refuses a daily schedule with no day checked", () => {
    expect(refusal({ kind: "daily", time: "08:30", weekdays: [] }).code).toBe(
      "schedule-trigger-invalid",
    );
  });

  it("sends repo and prompt only when they are set, and catch up only for daily", () => {
    const bare = scheduleRequest(form({ kind: "every", every: "1", catchUp: true, prompt: "  " }));
    expect(bare).toEqual({ bot: "daily", trigger: { kind: "every", everyMs: 3_600_000 } });
    const full = scheduleRequest(
      form({ kind: "every", every: "1", repo: "repo1", prompt: " triage " }),
    );
    expect(full).toEqual({
      bot: "daily",
      trigger: { kind: "every", everyMs: 3_600_000 },
      repo: "repo1",
      prompt: "triage",
    });
  });

  it("names a blank Time or Count as the field, not the flag", () => {
    const time = refusal({ kind: "daily", time: "  " });
    expect(time.code).toBe("schedule-trigger-invalid");
    expect(time.message).toBe("Time is required");
    const count = refusal({ kind: "every", every: "" });
    expect(count.code).toBe("schedule-trigger-invalid");
    expect(count.message).toBe("Count is required");
  });
});
