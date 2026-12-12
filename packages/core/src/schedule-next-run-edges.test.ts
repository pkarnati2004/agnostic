// Set before any Date is built: nextRun reads the process's zone, and these cases need DST.
const zone = process.env.TZ;
process.env.TZ = "America/New_York";

import { afterAll, describe, expect, it } from "vitest";
import { nextRun } from "./schedule-next-run.js";
import type { Trigger, Weekday } from "./schedule-trigger.js";

const WEEK: Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

function daily(time: string, weekdays: Weekday[] = WEEK): Trigger {
  return { kind: "daily", time, weekdays };
}

afterAll(() => {
  if (zone === undefined) {
    delete process.env.TZ;
  } else {
    process.env.TZ = zone;
  }
});

describe("nextRun, the edges of a daily slot", () => {
  it("is today's slot one second before it, and tomorrow's one millisecond after", () => {
    expect(nextRun(daily("08:30"), new Date(2026, 11, 8, 8, 29, 59))).toEqual(
      new Date(2026, 11, 8, 8, 30),
    );
    expect(nextRun(daily("08:30"), new Date(2026, 11, 8, 8, 29, 59, 999))).toEqual(
      new Date(2026, 11, 8, 8, 30),
    );
    expect(nextRun(daily("08:30"), new Date(2026, 11, 8, 8, 30, 0, 1))).toEqual(
      new Date(2026, 11, 9, 8, 30),
    );
  });

  it("with only Monday allowed is today before the slot and next Monday from it on", () => {
    const monday = daily("08:30", ["mon"]);
    // 2026-12-14 is a Monday.
    expect(nextRun(monday, new Date(2026, 11, 14, 8, 29))).toEqual(new Date(2026, 11, 14, 8, 30));
    expect(nextRun(monday, new Date(2026, 11, 14, 8, 30))).toEqual(new Date(2026, 11, 21, 8, 30));
    expect(nextRun(monday, new Date(2026, 11, 14, 8, 31))).toEqual(new Date(2026, 11, 21, 8, 30));
    // From a Sunday the next day is the Monday.
    expect(nextRun(monday, new Date(2026, 11, 13, 23, 0))).toEqual(new Date(2026, 11, 14, 8, 30));
  });

  it("is a week on from the last allowed weekday's passed slot", () => {
    // 2026-12-11 is a Friday.
    const friday = daily("08:30", ["fri"]);
    expect(nextRun(friday, new Date(2026, 11, 11, 9, 0))).toEqual(new Date(2026, 11, 18, 8, 30));
    const weekend = daily("08:30", ["sat", "sun"]);
    expect(nextRun(weekend, new Date(2026, 11, 13, 9, 0))).toEqual(new Date(2026, 11, 19, 8, 30));
  });

  it("lists all seven weekdays the same whatever their order", () => {
    const shuffled = daily("08:30", ["sun", "thu", "mon", "fri", "tue", "sat", "wed"]);
    for (let day = 1; day <= 14; day += 1) {
      const from = new Date(2026, 11, day, 12, 0);
      expect(nextRun(shuffled, from)).toEqual(new Date(2026, 11, day + 1, 8, 30));
      expect(nextRun(daily("08:30"), from)).toEqual(nextRun(shuffled, from));
    }
  });

  it("rolls over a month and a year", () => {
    expect(nextRun(daily("08:30"), new Date(2026, 11, 31, 9, 0))).toEqual(
      new Date(2027, 0, 1, 8, 30),
    );
    expect(nextRun(daily("00:00"), new Date(2026, 1, 28, 0, 0))).toEqual(
      new Date(2026, 2, 1, 0, 0),
    );
  });

  it("throws for a trigger with no weekday, which the schema refuses", () => {
    expect(() => nextRun(daily("08:30", []), new Date(2026, 11, 8))).toThrow(/no day/);
  });
});

describe("nextRun, an every interval", () => {
  it("adds elapsed time across the spring-forward hour", () => {
    // 01:30 EST; an hour later the wall clock reads 03:30 EDT.
    const from = new Date("2026-03-08T06:30:00.000Z");
    const next = nextRun({ kind: "every", everyMs: 3_600_000 }, from);
    expect(next?.toISOString()).toBe("2026-03-08T07:30:00.000Z");
    expect(next?.getHours()).toBe(3);
  });

  it("keeps the milliseconds of the start", () => {
    const from = new Date("2026-12-08T12:00:00.123Z");
    expect(nextRun({ kind: "every", everyMs: 60_000 }, from)?.toISOString()).toBe(
      "2026-12-08T12:01:00.123Z",
    );
  });
});
