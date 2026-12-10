import type { HarnessReport } from "@agnostic/core";
import { describe, expect, it } from "vitest";
import { createTestContext } from "../test-context.js";
import { doctorCommand } from "./doctor.js";
import { doctorResponse, harnessReport } from "./doctor-fixture.js";

async function lines(
  harnesses: HarnessReport[],
  unattended: HarnessReport["harness"][] = ["claude-code", "codex"],
): Promise<string[]> {
  const response = doctorResponse({ harnesses, unattended });
  const cli = createTestContext({ client: { doctor: () => Promise.resolve(response) } });
  await doctorCommand(cli.ctx).parseAsync([], { from: "user" });
  return cli.out.filter((line) => line.startsWith("unattended runs"));
}

const missing = (harness: HarnessReport["harness"]) =>
  harnessReport({ harness, path: null, version: null, login: "unknown", modelSource: "none" });

describe("the unattended runs line of agn doctor", () => {
  it("names the one installed agent that can run a bot with nobody attached", async () => {
    expect(await lines([harnessReport({}), missing("codex")])).toEqual([
      "unattended runs: claude-code",
    ]);
  });

  it("names both when two installed agents can", async () => {
    expect(await lines([harnessReport({}), harnessReport({ harness: "codex" })])).toEqual([
      "unattended runs: claude-code, codex",
    ]);
  });

  it("lists after the ones that can the installed ones that cannot", async () => {
    const rows = [
      harnessReport({ harness: "pi" }),
      harnessReport({}),
      harnessReport({ harness: "opencode" }),
    ];
    expect(await lines(rows)).toEqual([
      "unattended runs: claude-code (not available for pi, opencode)",
    ]);
  });

  it("says none when every installed agent lacks a form", async () => {
    expect(await lines([harnessReport({ harness: "pi" })])).toEqual([
      "unattended runs: none (not available for pi)",
    ]);
  });

  it("prints no line when nothing is installed, and ignores a harness that is not", async () => {
    expect(await lines([missing("claude-code"), missing("codex")])).toEqual([]);
    expect(await lines([])).toEqual([]);
  });
});
