import { describe, expect, it } from "vitest";
import { LimitsSchema, type PermissionMode, permissionWithin } from "./limits.js";

const MODES: PermissionMode[] = ["default", "edits", "full"];

describe("LimitsSchema", () => {
  it("fills every default from an empty object", () => {
    expect(LimitsSchema.parse({})).toEqual({
      repos: "all",
      maxRunning: 2,
      permissionMode: "default",
      allowIgnoreBudget: false,
      allowSkipTests: false,
      allowPush: false,
      allowPr: false,
    });
  });

  it("keeps every value it is given", () => {
    const limits = {
      repos: ["abcdefgh23"],
      maxRunning: 0,
      permissionMode: "full",
      allowIgnoreBudget: true,
      allowSkipTests: true,
      allowPush: true,
      allowPr: true,
    };
    expect(LimitsSchema.parse(limits)).toEqual(limits);
  });

  it("takes a list of repo ids, including an empty one", () => {
    expect(LimitsSchema.parse({ repos: ["abcdefgh23"] }).repos).toEqual(["abcdefgh23"]);
    expect(LimitsSchema.parse({ repos: [] }).repos).toEqual([]);
  });

  it("refuses repos that is neither all nor a list of ids", () => {
    expect(LimitsSchema.safeParse({ repos: "some" }).success).toBe(false);
    expect(LimitsSchema.safeParse({ repos: ["not-an-id"] }).success).toBe(false);
  });

  it("refuses an unknown key", () => {
    expect(LimitsSchema.safeParse({ tools: [] }).success).toBe(false);
    expect(LimitsSchema.safeParse({ permission_mode: "full" }).success).toBe(false);
  });

  it("refuses a negative, fractional or non-numeric maxRunning and takes 0", () => {
    expect(LimitsSchema.safeParse({ maxRunning: -1 }).success).toBe(false);
    expect(LimitsSchema.safeParse({ maxRunning: 1.5 }).success).toBe(false);
    expect(LimitsSchema.safeParse({ maxRunning: "two" }).success).toBe(false);
    expect(LimitsSchema.parse({ maxRunning: 0 }).maxRunning).toBe(0);
  });

  it("refuses an unknown permission mode", () => {
    expect(LimitsSchema.safeParse({ permissionMode: "yolo" }).success).toBe(false);
  });

  it("refuses a non-boolean flag, each by name", () => {
    for (const key of ["allowIgnoreBudget", "allowSkipTests", "allowPush", "allowPr"]) {
      expect(LimitsSchema.safeParse({ [key]: "yes" }).success).toBe(false);
      expect(LimitsSchema.safeParse({ [key]: 1 }).success).toBe(false);
    }
  });
});

describe("permissionWithin", () => {
  const cases = MODES.flatMap((requested, i) =>
    MODES.map((ceiling, j) => ({ requested, ceiling, expected: i <= j })),
  );

  it.each(cases)(
    "$requested under a $ceiling ceiling is $expected",
    ({ requested, ceiling, expected }) => {
      expect(permissionWithin(requested, ceiling)).toBe(expected);
    },
  );
});
