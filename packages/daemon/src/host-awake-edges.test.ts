import { describe, expect, it } from "vitest";
import { parsePmset, parseSleepTargets } from "./host-awake.js";

describe("parsePmset edges", () => {
  it("does not read displaysleep or disksleep as the sleep setting", () => {
    const text = " displaysleep 0\n disksleep 0\n";
    expect(parsePmset(text).awake).toBe("unknown");
  });

  it("reads sleep 0 with a trailing note as always awake", () => {
    expect(parsePmset(" sleep 0 (sleep prevented by powerd)\n")).toEqual({
      awake: "always",
      detail: "pmset sleep 0",
    });
  });

  it("reads Windows line endings", () => {
    expect(parsePmset(" sleep\t\t15\r\n displaysleep 5\r\n")).toEqual({
      awake: "may-sleep",
      detail: "sleeps after 15 min on this power source",
    });
    expect(parsePmset(" SleepDisabled 1\r\n sleep 10\r\n").awake).toBe("always");
  });

  it("does not treat SleepDisabled 0 as always awake", () => {
    expect(parsePmset(" SleepDisabled 0\n sleep 10\n").awake).toBe("may-sleep");
  });

  it("answers unknown when the capture has no sleep line", () => {
    expect(parsePmset(" standby 1\n powernap 0\n")).toEqual({
      awake: "unknown",
      detail: "pmset printed nothing agn can read",
    });
  });
});

describe("parseSleepTargets edges", () => {
  it("names sleep.target when only the first is not masked", () => {
    expect(parseSleepTargets("UnitFileState=static\nUnitFileState=masked\n").detail).toBe(
      "sleep.target is static",
    );
  });

  it("names suspend.target when only the second is not masked", () => {
    expect(parseSleepTargets("UnitFileState=masked\nUnitFileState=\n")).toEqual({
      awake: "may-sleep",
      detail: "suspend.target is not reported",
    });
  });

  it("reports may-sleep when the second unit is missing from the output", () => {
    expect(parseSleepTargets("UnitFileState=masked\n")).toEqual({
      awake: "may-sleep",
      detail: "suspend.target is not reported",
    });
  });

  it("reports an empty state as not reported", () => {
    expect(parseSleepTargets("UnitFileState=\nUnitFileState=\n").detail).toBe(
      "sleep.target is not reported",
    );
  });

  it("ignores other properties and Windows line endings", () => {
    const text =
      "Id=sleep.target\r\nUnitFileState=masked\r\n\r\nId=suspend.target\r\nUnitFileState=masked\r\n";
    expect(parseSleepTargets(text).awake).toBe("always");
  });
});
