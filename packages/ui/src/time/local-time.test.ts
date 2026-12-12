import { afterAll, expect, it, vi } from "vitest";
import { formatLocalTime } from "./local-time";

vi.stubEnv("TZ", "America/New_York");
afterAll(() => vi.unstubAllEnvs());

it("prints the moment in the browser's zone, to the minute", () => {
  expect(formatLocalTime("2026-12-10T08:05:00.000Z")).toBe("2026-12-10 03:05");
});

it("pads the month, the day and the hour, and moves the date back across midnight", () => {
  expect(formatLocalTime("2026-03-02T04:09:59.000Z")).toBe("2026-03-01 23:09");
});

it("moves the date forward across midnight when the zone is behind UTC", () => {
  expect(formatLocalTime("2026-12-31T23:30:00.000Z")).toBe("2026-12-31 18:30");
  expect(formatLocalTime("2026-12-31T05:00:00.000Z")).toBe("2026-12-31 00:00");
  expect(formatLocalTime("2026-12-31T04:59:00.000Z")).toBe("2026-12-30 23:59");
});

it("follows daylight saving: the same UTC hour reads an hour apart in summer", () => {
  expect(formatLocalTime("2026-07-01T04:00:00.000Z")).toBe("2026-07-01 00:00");
});
