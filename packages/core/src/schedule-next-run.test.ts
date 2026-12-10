// Set before any Date is built: nextRun reads the process's zone, and these cases need DST.
const zone = process.env.TZ;
process.env.TZ = "America/New_York";

import { afterAll, describe, expect, it } from "vitest";
import { nextRun } from "./schedule-next-run.js";
import type { Trigger } from "./schedule-trigger.js";

const EVERY_DAY: Extract<Trigger, { kind: "daily" }> = {
  kind: "daily",
  time: "08:30",
  weekdays: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
};

function daily(time: string): Trigger {
  return { ...EVERY_DAY, time };
}

// A worker runs more than one file, and the next one must get the zone it started with.
afterAll(() => {
  if (zone === undefined) {
    delete process.env.TZ;
  } else {
    process.env.TZ = zone;
  }
});

describe("nextRun", () => {
  it("is today's slot one minute before it", () => {
    // 2026-12-08 is a Tuesday.
    const next = nextRun(EVERY_DAY, new Date(2026, 11, 8, 8, 29));
    expect(next).toEqual(new Date(2026, 11, 8, 8, 30));
  });

  it("is tomorrow's slot at the slot itself", () => {
    const next = nextRun(EVERY_DAY, new Date(2026, 11, 8, 8, 30));
    expect(next).toEqual(new Date(2026, 11, 9, 8, 30));
  });

  it("is next Monday from a Tuesday when only Monday is allowed", () => {
    const monday: Trigger = { kind: "daily", time: "08:30", weekdays: ["mon"] };
    const next = nextRun(monday, new Date(2026, 11, 8, 7, 0));
    expect(next).toEqual(new Date(2026, 11, 14, 8, 30));
    expect(next?.getDay()).toBe(1);
  });

  it("is a week later on the only allowed day once its slot has passed", () => {
    const tuesday: Trigger = { kind: "daily", time: "08:30", weekdays: ["tue"] };
    const next = nextRun(tuesday, new Date(2026, 11, 8, 9, 0));
    expect(next).toEqual(new Date(2026, 11, 15, 8, 30));
  });

  it("fires a 02:30 that spring-forward skips at 03:30 that day", () => {
    const next = nextRun(daily("02:30"), new Date(2026, 2, 8, 1, 0));
    expect(next?.toISOString()).toBe("2026-03-08T07:30:00.000Z");
    expect(next?.getHours()).toBe(3);
    expect(next?.getMinutes()).toBe(30);
  });

  it("fires a 01:30 that fall-back repeats once, at the first", () => {
    const first = nextRun(daily("01:30"), new Date(2026, 10, 1, 0, 0));
    // 01:30 EDT, before the clocks go back at 02:00 EDT.
    expect(first?.toISOString()).toBe("2026-11-01T05:30:00.000Z");
    const second = nextRun(daily("01:30"), first ?? new Date(0));
    expect(second?.toISOString()).toBe("2026-11-02T06:30:00.000Z");
    // From the second 01:30 (EST), the next slot is still the next day's.
    const repeat = nextRun(daily("01:30"), new Date("2026-11-01T06:30:00.000Z"));
    expect(repeat?.toISOString()).toBe("2026-11-02T06:30:00.000Z");
  });

  it("adds every's milliseconds across the fall-back hour", () => {
    const from = new Date("2026-11-01T05:15:00.000Z");
    const next = nextRun({ kind: "every", everyMs: 3_600_000 }, from);
    expect(next?.getTime()).toBe(from.getTime() + 3_600_000);
    expect(next?.toISOString()).toBe("2026-11-01T06:15:00.000Z");
  });

  it("is null for a watch", () => {
    const watch: Trigger = { kind: "watch", path: "/tmp/in", quietMs: 1_000, gapMs: 1_000 };
    expect(nextRun(watch, new Date())).toBeNull();
  });
});
