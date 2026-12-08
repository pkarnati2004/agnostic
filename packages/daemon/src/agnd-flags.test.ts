import { describe, expect, it } from "vitest";
import { parseFlags } from "./agnd-flags.js";

describe("parseFlags", () => {
  it("refuses --port 0 for install, where the unit would move on every login", () => {
    expect(() => parseFlags("install", ["--port", "0"])).toThrow(/from 1 to 65535/);
  });

  it("takes --port 0 for start, where the OS picks a free port", () => {
    expect(parseFlags("start", ["--port", "0"])).toEqual({ port: 0, force: false, dryRun: false });
  });

  it("takes an install port from 1 to 65535 with --dry-run", () => {
    expect(parseFlags("install", ["--port", "7500", "--dry-run"])).toEqual({
      port: 7500,
      force: false,
      dryRun: true,
    });
    expect(() => parseFlags("install", ["--port", "65536"])).toThrow(/from 1 to 65535/);
  });

  it("refuses a flag it does not know", () => {
    expect(() => parseFlags("run", ["--verbose"])).toThrow(/unknown flag "--verbose"/);
  });
});
