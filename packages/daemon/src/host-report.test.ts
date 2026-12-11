import { ProcessError, type ProcessOptions, type RunResult } from "@agnostic/core";
import { describe, expect, it } from "vitest";
import { AWAKE_TIMEOUT_MS, type HostDeps, hostReport } from "./host-report.js";

type Call = { command: string; args: string[]; opts: ProcessOptions | undefined };

/** A `run` that records argv and answers as told, so no test reaches a real power manager. */
function fakeRun(answer: (command: string) => RunResult | Error) {
  const calls: Call[] = [];
  const run = (command: string, args: string[] = [], opts?: ProcessOptions) => {
    calls.push({ command, args, opts });
    const result = answer(command);
    return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
  };
  return { calls, run: run as HostDeps["run"] };
}

function output(stdout: string, stderr = ""): RunResult {
  return { stdout, stderr, exitCode: 0, durationMs: 1 };
}

function processError(code: string, command: string, stderr = ""): ProcessError {
  return new ProcessError(`${command} failed`, { code, command, args: [], exitCode: 1, stderr });
}

describe("hostReport", () => {
  it("runs pmset -g on macOS, once, with the five-second timeout", async () => {
    const { calls, run } = fakeRun(() => output(" sleep                0\n"));
    const report = await hostReport({ platform: "darwin", env: { PATH: "/usr/bin" }, run });
    expect(calls.map((call) => [call.command, call.args])).toEqual([["pmset", ["-g"]]]);
    expect(calls[0]?.opts?.timeoutMs).toBe(AWAKE_TIMEOUT_MS);
    expect(AWAKE_TIMEOUT_MS).toBe(5_000);
    expect(report).toEqual({
      platform: "darwin",
      container: false,
      awake: "always",
      awakeDetail: "pmset sleep 0",
    });
  });

  it("runs systemctl show for the two sleep targets on Linux", async () => {
    const { calls, run } = fakeRun(() => output("UnitFileState=masked\n\nUnitFileState=masked\n"));
    const report = await hostReport({ platform: "linux", env: {}, run });
    expect(calls.map((call) => [call.command, call.args])).toEqual([
      ["systemctl", ["show", "sleep.target", "suspend.target", "-p", "UnitFileState"]],
    ]);
    expect(calls[0]?.opts?.timeoutMs).toBe(5_000);
    expect(report.awake).toBe("always");
  });

  it("runs nothing in the container image and leaves sleep to the host", async () => {
    const { calls, run } = fakeRun(() => output(""));
    const report = await hostReport({ platform: "linux", env: { AGNOSTIC_CONTAINER: "1" }, run });
    expect(calls).toEqual([]);
    expect(report).toEqual({
      platform: "linux",
      container: true,
      awake: "not-applicable",
      awakeDetail: null,
    });
  });

  it("names the command when it is not on the PATH", async () => {
    const { run } = fakeRun((command) => processError("process-not-found", command));
    const report = await hostReport({ platform: "darwin", env: { PATH: "" }, run });
    expect(report.awake).toBe("unknown");
    expect(report.awakeDetail).toBe("pmset is not on the daemon's PATH");
  });

  it("answers unknown with the first 80 characters of stderr when the command fails", async () => {
    const stderr = `Failed to connect to bus: ${"x".repeat(100)}`;
    const { run } = fakeRun((command) => processError("process-failed", command, stderr));
    const report = await hostReport({ platform: "linux", env: {}, run });
    expect(report.awake).toBe("unknown");
    expect(report.awakeDetail).toBe(stderr.slice(0, 80));
  });

  it("puts stderr in the detail when the output cannot be read", async () => {
    const { run } = fakeRun(() => output("", "pmset: not permitted"));
    const report = await hostReport({ platform: "darwin", env: {}, run });
    expect(report).toMatchObject({ awake: "unknown", awakeDetail: "pmset: not permitted" });
  });

  it("says when the command timed out", async () => {
    const { run } = fakeRun((command) => processError("process-timeout", command));
    const report = await hostReport({ platform: "darwin", env: {}, run });
    expect(report.awakeDetail).toBe("pmset did not answer within 5 s");
  });

  it("answers platform other and unknown on Windows, and never runs or throws", async () => {
    const { calls, run } = fakeRun(() => new Error("never called"));
    const report = await hostReport({ platform: "win32", env: {}, run });
    expect(calls).toEqual([]);
    expect(report).toMatchObject({ platform: "other", container: false, awake: "unknown" });
  });

  it("answers unknown when run throws something that is not a ProcessError", async () => {
    const { run } = fakeRun(() => new Error("spawn failed"));
    const report = await hostReport({ platform: "darwin", env: {}, run });
    expect(report).toMatchObject({ awake: "unknown", awakeDetail: "spawn failed" });
  });
});
