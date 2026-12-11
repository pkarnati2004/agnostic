import { errorMessage, type HostReport, ProcessError, type run } from "@agnostic/core";
import { type AwakeReading, parsePmset, parseSleepTargets, SLEEP_TARGETS } from "./host-awake.js";

export type HostDeps = { platform: NodeJS.Platform; env: Record<string, string>; run: typeof run };

export const AWAKE_TIMEOUT_MS = 5_000;

const DETAIL_CHARS = 80;

type AwakeProbe = { command: string; args: string[]; parse: (stdout: string) => AwakeReading };

const PROBES: Record<"darwin" | "linux", AwakeProbe> = {
  darwin: { command: "pmset", args: ["-g"], parse: parsePmset },
  linux: {
    command: "systemctl",
    args: ["show", ...SLEEP_TARGETS, "-p", "UnitFileState"],
    parse: parseSleepTargets,
  },
};

/**
 * Reads the power setting and nothing else: no sudo, no write. In the container image the host
 * decides whether the machine sleeps, so nothing is run there. Never throws: a probe that fails
 * is an `unknown` the readiness check can show.
 */
export async function hostReport(deps: HostDeps): Promise<HostReport> {
  const platform =
    deps.platform === "darwin" || deps.platform === "linux" ? deps.platform : "other";
  const container = deps.env.AGNOSTIC_CONTAINER === "1";
  if (container) {
    return { platform, container, awake: "not-applicable", awakeDetail: null };
  }
  if (platform === "other") {
    return {
      platform,
      container,
      awake: "unknown",
      awakeDetail: "agn cannot read the sleep setting on this system",
    };
  }
  const reading = await readAwake(deps, PROBES[platform]);
  return { platform, container, awake: reading.awake, awakeDetail: reading.detail };
}

async function readAwake(deps: HostDeps, probe: AwakeProbe): Promise<AwakeReading> {
  try {
    const result = await deps.run(probe.command, probe.args, {
      env: deps.env,
      timeoutMs: AWAKE_TIMEOUT_MS,
    });
    const reading = probe.parse(result.stdout);
    const stderr = firstChars(result.stderr);
    return reading.awake === "unknown" && stderr !== "" ? { ...reading, detail: stderr } : reading;
  } catch (cause) {
    return { awake: "unknown", detail: failure(probe.command, cause) };
  }
}

function failure(command: string, cause: unknown): string {
  if (!(cause instanceof ProcessError)) {
    return firstChars(errorMessage(cause));
  }
  if (cause.code === "process-not-found") {
    return `${command} is not on the daemon's PATH`;
  }
  if (cause.code === "process-timeout") {
    return `${command} did not answer within ${AWAKE_TIMEOUT_MS / 1000} s`;
  }
  return firstChars(cause.stderr) || `${command} exited with code ${cause.exitCode ?? "unknown"}`;
}

function firstChars(text: string): string {
  return text.trim().slice(0, DETAIL_CHARS);
}
