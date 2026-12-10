import { describe, expect, it } from "vitest";
import { parseTriggerFlags, type TriggerFlags } from "./schedule-trigger.js";

function refusal(flags: TriggerFlags) {
  try {
    parseTriggerFlags(flags);
  } catch (cause) {
    return cause;
  }
  throw new Error(`${JSON.stringify(flags)} was accepted`);
}

describe("parseTriggerFlags edges", () => {
  it.each(["24:00", "23:60", "08:30:00", "0830", " 08:30", "08:30 ", "", "8:30", "ab:cd"])(
    "refuses --daily %j",
    (daily) => {
      expect(refusal({ daily })).toMatchObject({
        code: "schedule-trigger-invalid",
        message: expect.stringContaining("--daily"),
      });
    },
  );

  it.each(["00:00", "23:59"])("accepts --daily %s", (daily) => {
    expect(parseTriggerFlags({ daily })).toMatchObject({ kind: "daily", time: daily });
  });

  it.each(["mon,", "", "Mon", "mon,MON", "mon,,tue", "mon,tue,mon", "monday"])(
    "refuses --weekdays %j",
    (weekdays) => {
      expect(refusal({ daily: "08:30", weekdays })).toMatchObject({
        code: "schedule-trigger-invalid",
        message: expect.stringContaining("--weekdays"),
      });
    },
  );

  it("trims spaces around the listed days and keeps their order", () => {
    expect(parseTriggerFlags({ daily: "08:30", weekdays: "fri, mon" })).toMatchObject({
      weekdays: ["fri", "mon"],
    });
  });

  it.each(["1m", "60m", "1440m", "24h", "1h"])("accepts --every %s", (every) => {
    expect(parseTriggerFlags({ every })).toMatchObject({ kind: "every" });
  });

  it("reads 1440m as 24h in milliseconds", () => {
    expect(parseTriggerFlags({ every: "1440m" })).toEqual({ kind: "every", everyMs: 86_400_000 });
  });

  it.each(["1441m", "25h", "0m", "0h", "-5m", "5", "5d", "1.5h", "1h30m", "", "30s", "m"])(
    "refuses --every %j",
    (every) => {
      expect(refusal({ every })).toMatchObject({
        code: "schedule-trigger-invalid",
        message: expect.stringContaining("--every"),
      });
    },
  );

  it.each([
    ["30s", 30_000],
    ["1s", 1_000],
    ["5m", 300_000],
  ])("accepts --quiet %s", (quiet, quietMs) => {
    expect(parseTriggerFlags({ watch: "/in", quiet })).toMatchObject({ quietMs });
  });

  it.each(["0s", "0m", "1h", "1.5s", "10", ""])("refuses --quiet %j", (quiet) => {
    expect(refusal({ watch: "/in", quiet })).toMatchObject({
      code: "schedule-trigger-invalid",
      message: expect.stringContaining("--quiet"),
    });
  });

  it.each(["0m", "30s", "1d", "0h"])("refuses --gap %j", (gap) => {
    expect(refusal({ watch: "/in", gap })).toMatchObject({
      message: expect.stringContaining("--gap"),
    });
  });

  it("accepts --gap in hours", () => {
    expect(parseTriggerFlags({ watch: "/in", gap: "2h" })).toMatchObject({ gapMs: 7_200_000 });
  });

  it("does not compare --gap with --quiet; the daemon owns that rule", () => {
    expect(parseTriggerFlags({ watch: "/in", quiet: "5m", gap: "1m" })).toMatchObject({
      quietMs: 300_000,
      gapMs: 60_000,
    });
  });

  it.each([
    [{ daily: "08:30", watch: "/in" }, "--daily and --watch"],
    [{ every: "1h", watch: "/in" }, "--every and --watch"],
    [{ daily: "08:30", every: "1h", watch: "/in" }, "--daily and --every and --watch"],
  ] satisfies [TriggerFlags, string][])("refuses two triggers %j", (flags, named) => {
    expect(refusal(flags)).toMatchObject({
      code: "schedule-trigger-invalid",
      message: expect.stringContaining(named),
      hint: `Remove all but one of ${named}.`,
    });
  });

  it("refuses --quiet with --every and says to remove it or pass --watch", () => {
    expect(refusal({ every: "1h", quiet: "10s" })).toMatchObject({
      message: expect.stringContaining("--quiet only applies to --watch"),
      hint: "Remove --quiet, or pass --watch <value>.",
    });
  });

  it.each(["0m", "0h"])("names the range, not zero, for --every %s", (every) => {
    expect(refusal({ every })).toMatchObject({
      message: `--every ${every} is outside 1m to 24h`,
    });
  });

  it("ignores catchUp for every trigger; the daemon refuses it for every and watch", () => {
    const flags = { every: "1h", catchUp: true };
    expect(parseTriggerFlags(flags)).toEqual({ kind: "every", everyMs: 3_600_000 });
  });
});
