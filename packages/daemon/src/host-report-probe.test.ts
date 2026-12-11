import { ProcessError, type ProcessOptions, type RunResult } from "@agnostic/core";
import { describe, expect, it } from "vitest";
import { type HostDeps, hostReport } from "./host-report.js";

function recorder(answer: () => RunResult | Error) {
  const argv: string[][] = [];
  const run = (command: string, args: string[] = [], _opts?: ProcessOptions) => {
    argv.push([command, ...args]);
    const result = answer();
    return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
  };
  return { argv, run: run as HostDeps["run"] };
}

const OK: RunResult = { stdout: "", stderr: "", exitCode: 0, durationMs: 1 };

describe("hostReport probes", () => {
  it("runs exactly pmset -g on darwin and exactly the systemctl show on linux, never sudo", async () => {
    const mac = recorder(() => OK);
    await hostReport({ platform: "darwin", env: {}, run: mac.run });
    const linux = recorder(() => OK);
    await hostReport({ platform: "linux", env: {}, run: linux.run });
    expect(mac.argv).toEqual([["pmset", "-g"]]);
    expect(linux.argv).toEqual([
      ["systemctl", "show", "sleep.target", "suspend.target", "-p", "UnitFileState"],
    ]);
    expect([...mac.argv, ...linux.argv].flat()).not.toContain("sudo");
  });

  it("does not run in a container on darwin either", async () => {
    const { argv, run } = recorder(() => OK);
    const report = await hostReport({ platform: "darwin", env: { AGNOSTIC_CONTAINER: "1" }, run });
    expect(argv).toEqual([]);
    expect(report).toMatchObject({ container: true, awake: "not-applicable" });
  });

  it("probes when AGNOSTIC_CONTAINER is set to something other than 1", async () => {
    const { argv, run } = recorder(() => OK);
    const report = await hostReport({ platform: "darwin", env: { AGNOSTIC_CONTAINER: "0" }, run });
    expect(argv).toHaveLength(1);
    expect(report.container).toBe(false);
  });

  it("names the exit code when a non-zero exit has no stderr", async () => {
    const error = new ProcessError("failed", {
      code: "process-failed",
      command: "pmset",
      args: ["-g"],
      exitCode: 3,
      stderr: "",
    });
    const { run } = recorder(() => error);
    const report = await hostReport({ platform: "darwin", env: {}, run });
    expect(report).toMatchObject({ awake: "unknown", awakeDetail: "pmset exited with code 3" });
  });

  it("resolves, never rejects, when run throws a non-Error value", async () => {
    const run = (() => Promise.reject("boom")) as HostDeps["run"];
    const report = await hostReport({ platform: "linux", env: {}, run });
    expect(report.awake).toBe("unknown");
    expect(typeof report.awakeDetail).toBe("string");
  });
});
