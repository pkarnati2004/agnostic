import { readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  type AgnosticPaths,
  agnosticHome,
  agnosticPaths,
  type DaemonInfo,
  type DaemonProbe,
  isProcessAlive,
  probeDaemon,
  probeService,
  type ServiceDeps,
  serviceServesHome,
  spawn,
  startService,
} from "@agnostic/core";
import { DaemonError } from "./error.js";

const HEALTH_WAIT_MS = 5_000;
// launchd and systemd start the process on their own schedule, so the wait is longer than a spawn's.
export const SERVICE_WAIT_MS = 15_000;
export const EXIT_WAIT_MS = 5_000;
const POLL_MS = 100;
const LOG_TAIL_LINES = 20;

/**
 * Starts `agnd run` as its own process group with both streams in the log, then waits for the
 * daemon to answer on `/health`. A stale `daemon.json` is deleted first so the wait cannot
 * mistake the previous daemon's file for the new one's (ADR 005). With a login service installed
 * for this home, the service manager starts it instead, so the next login finds no second daemon.
 */
export async function startDaemon(opts: {
  home?: string;
  port?: number;
  entry: string[];
  deps?: ServiceDeps;
  waitMs?: number;
}): Promise<DaemonInfo> {
  const paths = pathsFor(opts.home);
  const probe = await probeDaemon(paths);
  if (probe.state === "running") {
    throw new DaemonError(`agnd is already running on port ${probe.info?.port}`, {
      code: "daemon-already-running",
      hint: "Run `agn daemon restart` to replace it.",
    });
  }
  const managed = await managedBy(opts.deps, paths);
  if (managed !== null) {
    refusePort(opts.port);
    // No rm of daemon.json here: the manager may have started agnd at login a moment ago.
    await startService(managed);
    return waitForDaemon(paths, { timeoutMs: opts.waitMs ?? SERVICE_WAIT_MS });
  }
  await rm(paths.daemon, { force: true });
  const [command = process.execPath, ...rest] = opts.entry;
  const args = [...rest, "run", ...(opts.port === undefined ? [] : ["--port", String(opts.port)])];
  const child = spawn(command, args, {
    detached: true,
    logFile: logFileOf(paths),
    env: { AGNOSTIC_HOME: paths.home },
  });
  child.unref();
  // A binary that cannot start says so through the wait below, not an unhandled rejection.
  child.catch(() => undefined);
  return waitForDaemon(paths, { timeoutMs: opts.waitMs ?? HEALTH_WAIT_MS });
}

/** Polls `/health` until a daemon other than `notPid` answers for this home, or gives up. */
export async function waitForDaemon(
  paths: AgnosticPaths,
  opts: { timeoutMs: number; notPid?: number; hint?: string },
): Promise<DaemonInfo> {
  const started = await waitFor(opts.timeoutMs, async () => {
    const attempt = await probeDaemon(paths);
    const fresh = attempt.state === "running" && attempt.info?.pid !== opts.notPid;
    return fresh ? attempt.info : null;
  });
  if (started === null) {
    const logFile = logFileOf(paths);
    const seconds = opts.timeoutMs / 1000;
    throw new DaemonError(`agnd did not answer within ${seconds}s\n${await tail(logFile)}`, {
      code: "daemon-start-failed",
      hint: [
        `The whole log is at ${logFile}.`,
        ...(opts.hint === undefined ? [] : [opts.hint]),
      ].join(" "),
    });
  }
  return started;
}

/** The deps to start through when a login service is installed for this home; null otherwise. */
async function managedBy(
  deps: ServiceDeps | undefined,
  paths: AgnosticPaths,
): Promise<ServiceDeps | null> {
  if (deps === undefined) {
    return null;
  }
  return (await serviceServesHome(await probeService(deps), paths.home)) ? deps : null;
}

/** config.yaml is the one source of the port while a service runs the daemon (pick 6). */
function refusePort(port: number | undefined): void {
  if (port !== undefined) {
    throw new DaemonError("the login service always starts agnd on the port in config.yaml", {
      code: "service-port-fixed",
      hint: `Run \`agn daemon install --port ${port}\` to change it.`,
    });
  }
}

export async function stopDaemon(opts: { home?: string }): Promise<void> {
  const paths = pathsFor(opts.home);
  const probe = await probeDaemon(paths);
  if (probe.info === null) {
    throw new DaemonError("agnd is not running", {
      code: "daemon-not-running",
      hint: "Run `agn daemon start` first.",
    });
  }
  await end(probe.info.pid);
  await rm(paths.daemon, { force: true });
}

/**
 * `--force` is for the case `stop` cannot handle: a pid that is alive but no longer answering.
 * Under a login service, a plain restart is the manager's (`kickstart -k`, `systemctl restart`).
 */
export async function restartDaemon(opts: {
  home?: string;
  port?: number;
  force?: boolean;
  entry: string[];
  deps?: ServiceDeps;
  waitMs?: number;
}): Promise<DaemonInfo> {
  const paths = pathsFor(opts.home);
  const managed = await managedBy(opts.deps, paths);
  if (managed !== null) {
    refusePort(opts.port);
  }
  if (opts.force === true) {
    const probe = await probeDaemon(paths);
    refuseForeign(probe, paths);
    for (const pid of held(probe)) {
      kill(pid, "SIGKILL");
      await waitFor(EXIT_WAIT_MS, () => Promise.resolve(isProcessAlive(pid) ? null : true));
    }
    await rm(paths.daemon, { force: true });
    if (managed !== null) {
      // The manager may already be restarting the killed pid; a start over it is harmless.
      await startService(managed);
      return waitForDaemon(paths, { timeoutMs: opts.waitMs ?? SERVICE_WAIT_MS });
    }
  } else if (managed !== null) {
    const before = (await probeDaemon(paths)).info?.pid;
    await startService(managed, { replace: true });
    const wait = {
      timeoutMs: opts.waitMs ?? SERVICE_WAIT_MS,
      ...(before === undefined ? {} : { notPid: before }),
    };
    return waitForDaemon(paths, wait);
  } else {
    await stopDaemon(opts).catch(rethrowUnlessStopped);
  }
  return startDaemon(opts);
}

/**
 * A daemon on our port that serves another state directory is somebody else's: probably the same
 * user with a second `AGNOSTIC_HOME`. `--force` says "end the daemon that is in my way", not "end
 * whatever holds this port", so it stops here and names the other home.
 */
export function refuseForeign(probe: DaemonProbe, paths: AgnosticPaths): void {
  if (probe.state !== "foreign") {
    return;
  }
  const home = probe.health?.home ?? "another state directory";
  throw new DaemonError(
    `port ${probe.info?.port ?? "?"} is held by an agn daemon for ${home}, not for ${paths.home}`,
    {
      code: "daemon-foreign-port",
      hint: "Stop that daemon where it lives, or start this one on another port with --port.",
    },
  );
}

/**
 * Which processes `--force` has to end before the port is free. Two pids can be in play: the one
 * `daemon.json` names, and the one answering `/health` when the file is stale. The answering pid
 * is killed only because it answered as agnd on that port - never because of its name - and
 * killing only the file's pid would leave the live daemon holding the port `start` needs.
 */
function held(probe: DaemonProbe): number[] {
  const pids = new Set<number>();
  for (const pid of [probe.info?.pid, probe.health?.pid]) {
    if (pid !== undefined && isProcessAlive(pid)) {
      pids.add(pid);
    }
  }
  return [...pids];
}

export function daemonStatus(opts: { home?: string }): Promise<DaemonProbe> {
  return probeDaemon(pathsFor(opts.home));
}

export function pathsFor(home: string | undefined): AgnosticPaths {
  return agnosticPaths(home === undefined ? agnosticHome() : resolve(home));
}

function logFileOf(paths: AgnosticPaths): string {
  return join(paths.logs, "agnd.log");
}

async function end(pid: number): Promise<void> {
  kill(pid, "SIGTERM");
  const gone = await waitFor(EXIT_WAIT_MS, () =>
    Promise.resolve(isProcessAlive(pid) ? null : true),
  );
  if (gone === null) {
    kill(pid, "SIGKILL");
  }
}

function kill(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(pid, signal);
  } catch (cause) {
    // Already gone is the outcome we wanted; anything else is a real problem.
    if (!(cause instanceof Error && "code" in cause && cause.code === "ESRCH")) {
      throw cause;
    }
  }
}

export async function waitFor<T>(
  timeoutMs: number,
  attempt: () => Promise<T | null>,
): Promise<T | null> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const result = await attempt();
    if (result !== null) {
      return result;
    }
    if (Date.now() >= deadline) {
      return null;
    }
    await new Promise((done) => setTimeout(done, POLL_MS));
  }
}

async function tail(file: string): Promise<string> {
  const text = await readFile(file, "utf8").catch(() => "");
  return text.trimEnd().split("\n").slice(-LOG_TAIL_LINES).join("\n");
}

function rethrowUnlessStopped(cause: unknown): void {
  if (!(cause instanceof DaemonError) || cause.code !== "daemon-not-running") {
    throw cause;
  }
}
