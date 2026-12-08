import { ProcessError, ServiceError } from "./error.js";
import type { run } from "./process.js";

export type ServicePlatform = "launchd" | "systemd";

/** The launchd label; the systemd unit is `agnd.service`. */
export const SERVICE_LABEL = "dev.agnostic.agnd";

export type ServiceSpec = {
  /** `agnd`'s own ENTRY plus "run": node, loader flags, the entry file. */
  argv: string[];
  /** PATH, HOME, LANG and AGNOSTIC_HOME as the installing shell had them; never a key. */
  env: Record<string, string>;
  logFile: string;
  workingDirectory: string;
};

/** `userHome` is required, never defaulted: a test cannot reach the real ~/Library by forgetting it. */
export type ServiceDeps = {
  userHome: string;
  platform: NodeJS.Platform;
  uid: number;
  run: typeof run;
};

export type ServiceStatus = { loaded: boolean; pid: number | null };

/** What differs between launchd and systemd, so the callers never branch on the platform. */
export type ServiceManager = {
  platform: ServicePlatform;
  /** The name `agn daemon status` prints: the launchd label or the systemd unit. */
  name: string;
  file(userHome: string): string;
  render(spec: ServiceSpec): string;
  /** The AGNOSTIC_HOME a rendered unit runs the daemon with, read back from its text. */
  home(text: string): string | null;
  commands(deps: Pick<ServiceDeps, "uid" | "userHome">): string[];
  load(deps: ServiceDeps): Promise<void>;
  unload(deps: ServiceDeps): Promise<void>;
  start(deps: ServiceDeps, replace: boolean): Promise<void>;
  status(deps: ServiceDeps): Promise<ServiceStatus>;
  /** What the manager needs told once the unit file is gone. */
  afterRemove(deps: ServiceDeps): Promise<void>;
};

export const CTL_TIMEOUT_MS = 15_000;

/** One launchctl or systemctl call; a refusal becomes `service-ctl-failed` with its stderr tail. */
export async function runCtl(deps: ServiceDeps, command: string, args: string[]): Promise<string> {
  try {
    const result = await deps.run(command, args, { timeoutMs: CTL_TIMEOUT_MS });
    return result.stdout;
  } catch (cause) {
    const detail = cause instanceof ProcessError ? cause.message : String(cause);
    throw new ServiceError(detail, {
      code: "service-ctl-failed",
      hint: `Run \`${[command, ...args].join(" ")}\` yourself to see the whole answer.`,
      cause,
    });
  }
}

/** Whether `command` exited non-zero, which is how both managers say "no such job". */
export function exitedNonZero(cause: unknown): boolean {
  return cause instanceof ProcessError && cause.code === "process-failed";
}
