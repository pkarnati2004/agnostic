import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parsePmset, parseSleepTargets } from "./host-awake.js";

const FIXTURES = fileURLToPath(new URL("../../../tests/fixtures/host/", import.meta.url));

function fixture(name: string): string {
  return readFileSync(`${FIXTURES}${name}`, "utf8");
}

describe("parsePmset", () => {
  it("reads sleep 0 on AC as always awake", () => {
    expect(parsePmset(fixture("pmset-ac-sleep-0.txt"))).toEqual({
      awake: "always",
      detail: "pmset sleep 0",
    });
  });

  it("reads sleep 10 on battery as may-sleep, naming the minutes", () => {
    expect(parsePmset(fixture("pmset-battery-sleep-10.txt"))).toEqual({
      awake: "may-sleep",
      detail: "sleeps after 10 min on this power source",
    });
  });

  it("reads a sleep value with a prevented-by note as the value alone", () => {
    expect(parsePmset(fixture("pmset-sleep-15-prevented.txt")).detail).toBe(
      "sleeps after 15 min on this power source",
    );
  });

  it("lets SleepDisabled 1 win over a non-zero sleep", () => {
    expect(parsePmset(fixture("pmset-sleep-disabled.txt"))).toEqual({
      awake: "always",
      detail: "pmset SleepDisabled 1",
    });
  });

  it("answers unknown for empty output and for an error message", () => {
    expect(parsePmset("").awake).toBe("unknown");
    expect(parsePmset("pmset: command not permitted\n")).toEqual({
      awake: "unknown",
      detail: "pmset printed nothing agn can read",
    });
  });
});

describe("parseSleepTargets", () => {
  it("reads both targets masked as always awake", () => {
    expect(parseSleepTargets(fixture("systemctl-masked.txt"))).toEqual({
      awake: "always",
      detail: "sleep.target and suspend.target are masked",
    });
  });

  it("names the first target that is not masked, and its state", () => {
    expect(parseSleepTargets(fixture("systemctl-suspend-enabled.txt"))).toEqual({
      awake: "may-sleep",
      detail: "suspend.target is enabled",
    });
    expect(parseSleepTargets("UnitFileState=static\n\nUnitFileState=masked\n").detail).toBe(
      "sleep.target is static",
    );
  });

  it("answers unknown when no UnitFileState line is there", () => {
    expect(parseSleepTargets("").awake).toBe("unknown");
    expect(parseSleepTargets("Failed to connect to bus").awake).toBe("unknown");
  });
});
