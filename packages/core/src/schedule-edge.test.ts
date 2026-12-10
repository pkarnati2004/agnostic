import { describe, expect, it } from "vitest";
import { TriggerSchema, WeekdaySchema } from "./schedule.js";
import { AddScheduleRequestSchema } from "./schedule-api.js";
import { DEFAULT_GAP_MS, DEFAULT_QUIET_MS, formatTrigger } from "./schedule-trigger.js";

const ALL_DAYS = [...WeekdaySchema.options];
const daily = { kind: "daily", time: "08:30", weekdays: ALL_DAYS } as const;
const watch = { kind: "watch", path: "/inbox", quietMs: 1_000, gapMs: 1_000 } as const;

describe("TriggerSchema edges", () => {
  it("accepts the first and last minute of the day", () => {
    expect(TriggerSchema.safeParse({ ...daily, time: "00:00" }).success).toBe(true);
    expect(TriggerSchema.safeParse({ ...daily, time: "23:59" }).success).toBe(true);
  });

  it.each([
    ["hour 24", { ...daily, time: "24:00" }],
    ["minute 60", { ...daily, time: "12:60" }],
    ["a time with seconds", { ...daily, time: "12:30:00" }],
    ["a missing weekdays key", { kind: "daily", time: "08:30" }],
    ["an empty weekdays array", { ...daily, weekdays: [] }],
    ["a duplicate weekday", { ...daily, weekdays: ["mon", "tue", "mon"] }],
    ["an unknown weekday", { ...daily, weekdays: ["funday"] }],
    ["a capitalised weekday", { ...daily, weekdays: ["Mon"] }],
    ["an interval of zero", { kind: "every", everyMs: 0 }],
    ["a negative interval", { kind: "every", everyMs: -60_000 }],
    ["a non-integer interval", { kind: "every", everyMs: 90_000.5 }],
    ["an interval given as a string", { kind: "every", everyMs: "60000" }],
    ["a negative quiet period", { ...watch, quietMs: -1 }],
    ["a negative gap", { ...watch, gapMs: -1 }],
    ["a gap under a second", { ...watch, gapMs: 999 }],
    ["a watch with no quiet period (no default in the schema)", { kind: "watch", path: "/x" }],
    ["an unknown kind", { kind: "cron" }],
    ["no kind", { time: "08:30" }],
  ])("refuses %s", (_name, trigger) => {
    expect(TriggerSchema.safeParse(trigger).success).toBe(false);
  });

  it("keeps the interval bounds at exactly 1 minute and 24 hours, as the handoff says", () => {
    expect(TriggerSchema.safeParse({ kind: "every", everyMs: 59_999 }).success).toBe(false);
    expect(TriggerSchema.safeParse({ kind: "every", everyMs: 60_000 }).success).toBe(true);
    expect(TriggerSchema.safeParse({ kind: "every", everyMs: 86_400_000 }).success).toBe(true);
    expect(TriggerSchema.safeParse({ kind: "every", everyMs: 86_400_001 }).success).toBe(false);
  });

  it("accepts a single weekday and all seven", () => {
    expect(TriggerSchema.safeParse({ ...daily, weekdays: ["sun"] }).success).toBe(true);
    expect(TriggerSchema.safeParse({ ...daily, weekdays: ALL_DAYS }).success).toBe(true);
  });
});

describe("AddScheduleRequestSchema and catchUp", () => {
  it("accepts catchUp on any trigger kind; the request schema does not tie it to daily", () => {
    for (const trigger of [{ kind: "every", everyMs: 60_000 }, watch]) {
      expect(AddScheduleRequestSchema.safeParse({ bot: "b", trigger, catchUp: true }).success).toBe(
        true,
      );
    }
  });

  it("refuses an unknown key and a bad bot name", () => {
    const trigger = { kind: "every", everyMs: 60_000 };
    expect(AddScheduleRequestSchema.safeParse({ bot: "b", trigger, cron: "x" }).success).toBe(
      false,
    );
    expect(AddScheduleRequestSchema.safeParse({ bot: "../b", trigger }).success).toBe(false);
    expect(AddScheduleRequestSchema.safeParse({ bot: "b", trigger, prompt: "" }).success).toBe(
      false,
    );
  });
});

describe("formatTrigger forms", () => {
  it("prints every weekday subset in week order", () => {
    const text = (weekdays: (typeof ALL_DAYS)[number][]) =>
      formatTrigger({ kind: "daily", time: "00:00", weekdays });
    expect(text(["fri", "mon", "wed"])).toBe("daily 00:00 mon,wed,fri");
    expect(text(["sun", "sat"])).toBe("daily 00:00 sat,sun");
    expect(text(["thu"])).toBe("daily 00:00 thu");
    expect(text([...ALL_DAYS].reverse())).toBe("daily 00:00");
  });

  it("prints intervals as hours, minutes or seconds", () => {
    const text = (everyMs: number) => formatTrigger({ kind: "every", everyMs });
    expect(text(60_000)).toBe("every 1m");
    expect(text(90 * 60_000)).toBe("every 90m");
    expect(text(2 * 3_600_000)).toBe("every 2h");
    expect(text(61_000)).toBe("every 61s");
    expect(text(90_000)).toBe("every 90s");
  });

  it("prints a watch trigger as its path only, whatever the quiet period and gap", () => {
    const withDefaults = { ...watch, quietMs: DEFAULT_QUIET_MS, gapMs: DEFAULT_GAP_MS };
    expect(formatTrigger(withDefaults)).toBe("watch /inbox");
    expect(formatTrigger({ ...watch, quietMs: 5_000, gapMs: 60_000 })).toBe("watch /inbox");
  });

  it("keeps the documented watch defaults", () => {
    expect(DEFAULT_QUIET_MS).toBe(30_000);
    expect(DEFAULT_GAP_MS).toBe(300_000);
  });
});
