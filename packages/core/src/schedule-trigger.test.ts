import { describe, expect, it } from "vitest";
import { WeekdaySchema } from "./schedule.js";
import {
  DEFAULT_GAP_MS,
  DEFAULT_QUIET_MS,
  parseDuration,
  parseTriggerFlags,
  type TriggerFlags,
} from "./schedule-trigger.js";

function refusal(flags: TriggerFlags) {
  try {
    parseTriggerFlags(flags);
  } catch (cause) {
    return cause;
  }
  throw new Error(`${JSON.stringify(flags)} was accepted`);
}

describe("parseTriggerFlags", () => {
  it("reads --daily as every day of the week", () => {
    expect(parseTriggerFlags({ daily: "08:30" })).toEqual({
      kind: "daily",
      time: "08:30",
      weekdays: WeekdaySchema.options,
    });
  });

  it("reads --weekdays as the listed days", () => {
    expect(parseTriggerFlags({ daily: "08:30", weekdays: "mon,tue" })).toEqual({
      kind: "daily",
      time: "08:30",
      weekdays: ["mon", "tue"],
    });
  });

  it("reads --every in minutes and hours", () => {
    expect(parseTriggerFlags({ every: "90m" })).toEqual({ kind: "every", everyMs: 5_400_000 });
    expect(parseTriggerFlags({ every: "1h" })).toEqual({ kind: "every", everyMs: 3_600_000 });
  });

  it("fills the quiet and gap defaults for --watch and keeps the path as given", () => {
    expect(parseTriggerFlags({ watch: "./inbox" })).toEqual({
      kind: "watch",
      path: "./inbox",
      quietMs: DEFAULT_QUIET_MS,
      gapMs: DEFAULT_GAP_MS,
    });
  });

  it("takes --quiet and --gap as given", () => {
    expect(parseTriggerFlags({ watch: "/in", quiet: "10s", gap: "1m" })).toEqual({
      kind: "watch",
      path: "/in",
      quietMs: 10_000,
      gapMs: 60_000,
    });
  });

  it.each([
    [{ every: "30s" }, '--every: "30s" is not in m or h'],
    [{ every: "25h" }, "--every"],
    [{ every: "0m" }, "--every 0m is outside 1m to 24h"],
    [{ daily: "8:30" }, "--daily"],
    [{ daily: "24:00" }, "--daily"],
    [{ daily: "08:30", every: "1h" }, "--daily and --every"],
    [{}, "a schedule needs a trigger"],
    [{ weekdays: "mon" }, "--weekdays only applies to --daily"],
    [{ gap: "5m" }, "--gap only applies to --watch"],
    [{ daily: "08:30", weekdays: "mon,funday" }, "--weekdays"],
    [{ daily: "08:30", weekdays: "mon,mon" }, "--weekdays"],
    [{ every: "1h", weekdays: "mon" }, "--weekdays"],
    [{ daily: "08:30", quiet: "10s" }, "--quiet"],
    [{ watch: "/in", gap: "10s" }, "--gap"],
    [{ watch: "/in", quiet: "0s" }, "--quiet"],
    [{ watch: "" }, "--watch"],
  ] satisfies [TriggerFlags, string][])("refuses %j naming %s", (flags, named) => {
    const cause = refusal(flags);
    expect(cause).toMatchObject({ code: "schedule-trigger-invalid" });
    expect((cause as Error).message).toContain(named);
  });

  it("gives a hint with every refusal", () => {
    expect(refusal({ every: "30s" })).toMatchObject({ hint: expect.stringContaining("m, h") });
    expect(refusal({ every: "25h" })).toMatchObject({ hint: expect.stringContaining("--daily") });
  });
});

describe("parseDuration", () => {
  it("reads seconds, minutes and hours", () => {
    expect(parseDuration("30s", ["s"])).toBe(30_000);
    expect(parseDuration("5m", ["m"])).toBe(300_000);
    expect(parseDuration("2h", ["h"])).toBe(7_200_000);
  });

  it.each(["5", "m", "1.5h", " 5m", "5 m", "-5m", "5d"])("refuses %j", (text) => {
    expect(() => parseDuration(text, ["s", "m", "h"])).toThrow(/is not a duration/);
  });

  it("refuses a unit the caller does not allow", () => {
    expect(() => parseDuration("30s", ["m", "h"])).toThrow(/"30s" is not in m or h/);
  });
});
