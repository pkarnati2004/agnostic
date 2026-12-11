import { describe, expect, it } from "vitest";
import { type RemoteCheck, remoteLines, remoteReady } from "./doctor-remote.js";

function make(state: RemoteCheck["state"], hint: string | null = "h"): RemoteCheck {
  return { name: "agents", state, text: "t", hint };
}

describe("remoteReady and the ready line", () => {
  it("counts fails only, not warns", () => {
    const checks = [make("fail"), make("fail"), make("warn"), make("ok"), make("n/a")];
    expect(remoteReady(checks)).toBe(false);
    expect(remoteLines(checks).at(-1)).toBe("ready: no (2 to fix)");
  });

  it("is ready with warns and n/a only, and with no checks", () => {
    expect(remoteReady([make("warn"), make("n/a"), make("ok")])).toBe(true);
    expect(remoteReady([])).toBe(true);
    expect(remoteLines([])).toEqual(["ready: yes"]);
  });

  it("prints no hint under ok, n/a, or a null hint", () => {
    const lines = remoteLines([make("ok"), make("n/a"), make("fail", null)]);
    expect(lines.some((line) => line.includes("hint:"))).toBe(false);
  });
});
