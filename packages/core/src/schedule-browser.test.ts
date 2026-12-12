import { describe, expect, it } from "vitest";
import { formatTrigger, parseTriggerFlags, type Trigger, WEEKDAYS } from "./browser.js";
import { TriggerSchema } from "./schedule.js";

const VARIANTS: Trigger[] = [
  { kind: "daily", time: "08:30", weekdays: [...WEEKDAYS] },
  { kind: "daily", time: "23:59", weekdays: ["mon", "fri"] },
  { kind: "every", everyMs: 60_000 },
  { kind: "every", everyMs: 24 * 60 * 60_000 },
  { kind: "watch", path: "inbox", quietMs: 30_000, gapMs: 300_000 },
];

describe("schedule trigger through the browser entry", () => {
  it("parses flags and prints the text the schema accepts back", () => {
    const trigger = parseTriggerFlags({ daily: "07:15", weekdays: "tue,thu" });
    expect(trigger).toEqual({ kind: "daily", time: "07:15", weekdays: ["tue", "thu"] });
    expect(TriggerSchema.parse(trigger)).toEqual(trigger);
    expect(formatTrigger(trigger)).toBe("daily 07:15 tue,thu");
  });

  it("parses an every flag and a watch flag with the defaults", () => {
    expect(parseTriggerFlags({ every: "5m" })).toEqual({ kind: "every", everyMs: 300_000 });
    expect(parseTriggerFlags({ watch: "inbox" })).toMatchObject({ kind: "watch", path: "inbox" });
  });

  it("refuses a bad time and an unknown weekday with a CoreError", () => {
    expect(() => parseTriggerFlags({ daily: "25:00" })).toThrow();
    expect(() => parseTriggerFlags({ daily: "08:00", weekdays: "mon,funday" })).toThrow();
  });
});

describe("TriggerSchema", () => {
  it("accepts every variant the Trigger type allows", () => {
    for (const trigger of VARIANTS) {
      expect(TriggerSchema.parse(trigger), formatTrigger(trigger)).toEqual(trigger);
    }
  });

  it("refuses an unknown kind, a bound breach and an unknown key", () => {
    const bad: unknown[] = [
      { kind: "cron", expr: "* * * * *" },
      { kind: "every", everyMs: 59_999 },
      { kind: "every", everyMs: 24 * 60 * 60_000 + 1 },
      { kind: "daily", time: "8:30", weekdays: ["mon"] },
      { kind: "daily", time: "08:30", weekdays: ["mon", "mon"] },
      { kind: "every", everyMs: 60_000, extra: 1 },
      {},
    ];
    for (const value of bad) {
      expect(TriggerSchema.safeParse(value).success, JSON.stringify(value)).toBe(false);
    }
  });
});
