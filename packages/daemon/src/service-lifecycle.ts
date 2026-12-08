import { mkdir, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  type AgnosticPaths,
  type DaemonInfo,
  isProcessAlive,
  loadService,
  probeDaemon,
  probeService,
  readDaemonInfo,
  removeService,
  renderService,
  run,
  type ServiceDeps,
  ServiceError,
  type ServiceProbe,
  type ServiceReport,
  type ServiceSpec,
  serviceCommands,
  serviceFile,
  serviceManager,
  servicePlatform,
  serviceServesHome,
  unloadService,
  writeService,
} from "@agnostic/core";
import { writeDaemonConfig } from "./daemon-config-write.js";
import {
  EXIT_WAIT_MS,
  pathsFor,
  refuseForeign,
  SERVICE_WAIT_MS,
  stopDaemon,
  waitFor,
  waitForDaemon,
} from "./lifecycle.js";

export type InstallResult = { file: string; stoppedPid: number | null; info: DaemonInfo };

const STILL_INSTALLED =
  "The service is still installed and retrying; `agn daemon uninstall` removes it, `agn daemon install --port <n>` moves it.";

/**
 * Stops a daemon started from a terminal (its tmux sessions survive and the executor reattaches),
 * writes the unit, reloads it and waits for `/health`. Running it again rewrites, unloads and loads.
 */
export async function installService(opts: {
  home?: string;
  port?: number;
  entry: string[];
  env: NodeJS.ProcessEnv;
  deps: ServiceDeps;
  waitMs?: number;
}): Promise<InstallResult> {
  // Refuses an unsupported platform before anything is stopped or written.
  serviceManager(opts.deps.platform);
  refuseFromSource(opts.entry);
  const paths = pathsFor(opts.home);
  const service = await probeService(opts.deps);
  await refuseOtherHome(service, paths);
  const probe = await probeDaemon(paths);
  refuseForeign(probe, paths);
  let stoppedPid: number | null = null;
  if (probe.state === "stale") {
    await rm(paths.daemon, { force: true });
  }
  // The service's own daemon is stopped by the unload below, not by a signal from here.
  if (probe.state === "running" && probe.info !== null && !runsUnder(service, probe.info.pid)) {
    await stopDaemon({ home: paths.home });
    stoppedPid = probe.info.pid;
  }
  if (opts.port !== undefined) {
    await writeDaemonConfig(paths, { port: opts.port });
  }
  await mkdir(paths.logs, { recursive: true });
  await unloadService(opts.deps);
  const file = await writeService(opts.deps, serviceSpec(paths, opts));
  await loadService(opts.deps);
  // A slow unload can leave the old daemon answering /health for a moment; it is not the new one.
  const info = await waitForDaemon(paths, {
    timeoutMs: opts.waitMs ?? SERVICE_WAIT_MS,
    hint: STILL_INSTALLED,
    ...(service.loaded && service.pid !== null ? { notPid: service.pid } : {}),
  });
  return { file, stoppedPid, info };
}

function runsUnder(service: ServiceProbe, pid: number): boolean {
  return service.loaded && service.pid === pid;
}

const LOADER_FLAGS = ["--import", "--require", "--loader", "--experimental-loader", "-r"];

/**
 * A unit that starts agnd through tsx or another loader crash-loops at login: the loader resolves
 * from a checkout's node_modules that launchd and systemd never run in.
 */
function refuseFromSource(entry: string[]): void {
  const loader = entry.find((arg) =>
    LOADER_FLAGS.some((flag) => arg === flag || arg.startsWith(`${flag}=`)),
  );
  const script = entry[entry.length - 1] ?? "";
  if (loader === undefined && !script.endsWith(".ts")) {
    return;
  }
  throw new ServiceError(`agnd is running from source (${loader ?? script}), not from a build`, {
    code: "service-from-source",
    hint: "Install the published agnostic-dev package or a built bundle; `--dry-run` still works.",
  });
}

/** One unit per user: the one installed for another AGNOSTIC_HOME is that home's to replace. */
async function refuseOtherHome(service: ServiceProbe, paths: AgnosticPaths): Promise<void> {
  // Install always writes AGNOSTIC_HOME, so a unit without it is a hand edit: replace or remove it.
  if (!service.installed || service.home === null) {
    return;
  }
  if (await serviceServesHome(service, paths.home)) {
    return;
  }
  throw new ServiceError(
    `the installed login service runs agnd for ${service.home}, not for ${paths.home}`,
    {
      code: "service-other-home",
      hint: `Run \`agn daemon uninstall\` with AGNOSTIC_HOME=${service.home} first.`,
    },
  );
}

/** What install would write and run, with nothing written and nothing run. */
export function dryRunService(opts: {
  home?: string;
  entry: string[];
  env: NodeJS.ProcessEnv;
  deps: ServiceDeps;
}): { file: string; text: string; commands: string[] } {
  const { platform } = serviceManager(opts.deps.platform);
  const paths = pathsFor(opts.home);
  return {
    file: serviceFile(opts.deps.userHome, platform),
    text: renderService(platform, serviceSpec(paths, opts)),
    commands: serviceCommands(platform, opts.deps),
  };
}

/** Logs and config.yaml stay; daemon.json goes only once the process it names has exited. */
export async function uninstallService(opts: {
  home?: string;
  deps: ServiceDeps;
}): Promise<{ file: string }> {
  serviceManager(opts.deps.platform);
  const probe = await probeService(opts.deps);
  if (!probe.installed || probe.file === null) {
    throw new ServiceError("agnd is not installed as a login service", {
      code: "service-not-installed",
      hint: "Run `agn daemon install` to install it.",
    });
  }
  const paths = pathsFor(opts.home);
  await refuseOtherHome(probe, paths);
  const info = await readDaemonInfo(paths);
  await unloadService(opts.deps);
  await removeService(opts.deps);
  // A daemon started from a terminal outlives the unload, and its daemon.json stays true.
  if (info !== null && info.pid === probe.pid) {
    const pid = info.pid;
    await waitFor(EXIT_WAIT_MS, () => Promise.resolve(isProcessAlive(pid) ? null : true));
    if (!isProcessAlive(pid)) {
      await rm(paths.daemon, { force: true });
    }
  }
  return { file: probe.file };
}

/** This process's own user and launchd domain; only the bin and the server build it, never a test. */
export function serviceDeps(userHome: string): ServiceDeps {
  return { userHome, platform: process.platform, uid: process.getuid?.() ?? 0, run };
}

/**
 * For `agn doctor`: the probe from this process's own user, and whether it is this daemon. A
 * manager that cannot be asked, or a unit agn cannot read, is reported with its reason.
 */
export async function serviceReport(deps: ServiceDeps, daemonPid: number): Promise<ServiceReport> {
  let probe: ServiceProbe;
  try {
    probe = await probeService(deps);
  } catch (cause) {
    if (!(cause instanceof ServiceError)) {
      throw cause;
    }
    const platform = servicePlatform(deps.platform);
    return {
      platform,
      installed: true,
      file: platform === null ? null : serviceFile(deps.userHome, platform),
      loaded: false,
      runsThisDaemon: false,
      reason: cause.message,
    };
  }
  return {
    platform: probe.platform,
    installed: probe.installed,
    file: probe.file,
    loaded: probe.loaded,
    runsThisDaemon: probe.pid === daemonPid,
  };
}

const ALLOWED_ENV = ["PATH", "HOME", "LANG", "AGNOSTIC_HOME"] as const;

/**
 * The only variables a unit carries. A provider key must never land in a file launchd or systemd
 * reads, so the service's daemon sees none until agn keeps keys elsewhere.
 */
export function serviceEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  const kept: Record<string, string> = {
    PATH: env.PATH ?? "/usr/bin:/bin",
    HOME: env.HOME ?? homedir(),
  };
  for (const key of ALLOWED_ENV) {
    const value = env[key];
    if (value !== undefined && value !== "") {
      kept[key] = value;
    }
  }
  return kept;
}

/** AGNOSTIC_HOME is always written, resolved, so the unit says which state directory it serves. */
function serviceSpec(
  paths: AgnosticPaths,
  opts: { entry: string[]; env: NodeJS.ProcessEnv; deps: ServiceDeps },
): ServiceSpec {
  return {
    argv: [...opts.entry, "run"],
    env: { ...serviceEnv(opts.env), AGNOSTIC_HOME: paths.home },
    logFile: join(paths.logs, "agnd.log"),
    workingDirectory: opts.deps.userHome,
  };
}
