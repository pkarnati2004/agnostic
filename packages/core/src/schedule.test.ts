import { describe, expect, it } from "vitest";
import { type Schedule, ScheduleSchema, TriggerSchema, WeekdaySchema } from "./schedule.js";
import { AddScheduleRequestSchema } from "./schedule-api.js";
import {
  DEFAULT_GAP_MS,
  DEFAULT_QUIET_MS,
  formatTrigger,
  type Trigger,
} from "./schedule-trigger.js";

const ALL_DAYS = [...WeekdaySchema.options];
const daily: Trigger = { kind: "daily", time: "08:30", weekdays: ALL_DAYS };
const every: Trigger = { kind: "every", everyMs: 3_600_000 };
const watch: Trigger = {
  kind: "watch",
  path: "/Users/dev/agnostic-memory/inbox",
  quietMs: DEFAULT_QUIET_MS,
  gapMs: DEFAULT_GAP_MS,
};

const schedule: Schedule = {
  id: "s4c8h2wxyz",
  bot: "daily",
  trigger: daily,
  enabled: true,
  catchUp: false,
  repoId: null,
  prompt: null,
  lastRunAt: null,
  lastTaskId: null,
  nextRunAt: "2026-12-11T08:30:00.000Z",
  createdAt: "2026-12-10T12:00:00.000Z",
  updatedAt: "2026-12-10T12:00:00.000Z",
};

describe("TriggerSchema", () => {
  it("accepts the three kinds", () => {
    for (const trigger of [daily, every, watch]) {
      expect(TriggerSchema.parse(trigger)).toEqual(trigger);
    }
    expect(TriggerSchema.parse({ ...daily, weekdays: ["mon"] })).toMatchObject({
      weekdays: ["mon"],
    });
    expect(TriggerSchema.parse({ kind: "every", everyMs: 60_000 })).toBeTruthy();
    expect(TriggerSchema.parse({ kind: "every", everyMs: 24 * 3_600_000 })).toBeTruthy();
  });

  it.each([
    ["a time without a leading zero", { ...daily, time: "8:30" }],
    ["an hour past 23", { ...daily, time: "24:00" }],
    ["no weekdays", { ...daily, weekdays: [] }],
    ["a weekday it does not know", { ...daily, weekdays: ["monday"] }],
    ["a weekday listed twice", { ...daily, weekdays: ["mon", "mon"] }],
    ["an interval under a minute", { kind: "every", everyMs: 59_000 }],
    ["an interval over a day", { kind: "every", everyMs: 24 * 3_600_000 + 60_000 }],
    ["a fractional interval", { kind: "every", everyMs: 60_000.5 }],
    ["an empty watch path", { ...watch, path: "" }],
    ["a quiet period under a second", { ...watch, quietMs: 999 }],
    ["an unknown key", { ...every, cron: "* * * * *" }],
    ["an unknown kind", { kind: "cron", expr: "* * * * *" }],
  ])("refuses %s", (_name, trigger) => {
    expect(TriggerSchema.safeParse(trigger).success).toBe(false);
  });
});

describe("ScheduleSchema", () => {
  it("accepts a full row and refuses a bad id, bot name or timestamp", () => {
    expect(ScheduleSchema.parse(schedule)).toEqual(schedule);
    const withRepo = { ...schedule, repoId: "r7k2m4pqrs", prompt: "Summarise the inbox." };
    expect(ScheduleSchema.parse(withRepo)).toEqual(withRepo);
    expect(ScheduleSchema.safeParse({ ...schedule, id: "nope" }).success).toBe(false);
    expect(ScheduleSchema.safeParse({ ...schedule, bot: "../x" }).success).toBe(false);
    expect(ScheduleSchema.safeParse({ ...schedule, nextRunAt: "tomorrow" }).success).toBe(false);
    expect(ScheduleSchema.safeParse({ ...schedule, prompt: "" }).success).toBe(false);
    expect(ScheduleSchema.safeParse({ ...schedule, extra: 1 }).success).toBe(false);
  });
});

describe("AddScheduleRequestSchema", () => {
  it("takes a bot and a trigger, with catchUp, repo and prompt optional", () => {
    expect(AddScheduleRequestSchema.parse({ bot: "daily", trigger: every })).toEqual({
      bot: "daily",
      trigger: every,
    });
    const full = { bot: "lead", trigger: daily, catchUp: true, repo: "r7k2m4pqrs", prompt: "go" };
    expect(AddScheduleRequestSchema.parse(full)).toEqual(full);
    expect(AddScheduleRequestSchema.safeParse({ bot: "daily" }).success).toBe(false);
    expect(
      AddScheduleRequestSchema.safeParse({ bot: "daily", trigger: every, repo: "x" }).success,
    ).toBe(false);
  });
});

describe("formatTrigger", () => {
  it("prints a daily trigger with no weekdays when it runs on all seven", () => {
    expect(formatTrigger(daily)).toBe("daily 08:30");
  });

  it("prints the weekdays in week order, whatever order they were given in", () => {
    expect(formatTrigger({ ...daily, weekdays: ["tue", "mon"] })).toBe("daily 08:30 mon,tue");
  });

  it("prints an interval in whole hours when it can, else minutes", () => {
    expect(formatTrigger(every)).toBe("every 1h");
    expect(formatTrigger({ kind: "every", everyMs: 90 * 60_000 })).toBe("every 90m");
    expect(formatTrigger({ kind: "every", everyMs: 24 * 3_600_000 })).toBe("every 24h");
  });

  it("prints a watch trigger with its path", () => {
    expect(formatTrigger(watch)).toBe("watch /Users/dev/agnostic-memory/inbox");
  });
});
