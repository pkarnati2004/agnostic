import { afterAll, describe, expect, it, vi } from "vitest";
import { scheduleRow } from "./schedule-fixture";
import { lastText, nextText, scheduleState } from "./schedule-lines";

vi.stubEnv("TZ", "America/New_York");
afterAll(() => vi.unstubAllEnvs());

describe("scheduleState", () => {
  it("puts a problem over paused, and paused over on", () => {
    expect(scheduleState(scheduleRow({ problem: "bot missing", enabled: false }))).toEqual({
      text: "problem: bot missing",
      tone: "failed",
    });
    expect(scheduleState(scheduleRow({ enabled: false }))).toEqual({
      text: "paused",
      tone: "muted",
    });
    expect(scheduleState(scheduleRow())).toEqual({ text: "on", tone: "muted" });
  });
});

describe("nextText and lastText", () => {
  it("prints the next run in local time while the row is on", () => {
    expect(nextText(scheduleRow())).toBe("2026-12-10 08:00");
  });

  it("prints - for a watch and for a paused row, whatever nextRunAt says", () => {
    const watch = scheduleRow({
      trigger: { kind: "watch", path: "/w", quietMs: 30_000, gapMs: 300_000 },
    });
    expect(nextText(watch)).toBe("-");
    expect(nextText(scheduleRow({ enabled: false }))).toBe("-");
  });

  it("prints - for a schedule that has not run, else the last run's local time", () => {
    expect(lastText(scheduleRow())).toBe("-");
    expect(lastText(scheduleRow({ lastRunAt: "2026-12-10T08:05:00.000Z" }))).toBe(
      "2026-12-10 03:05",
    );
  });
});
