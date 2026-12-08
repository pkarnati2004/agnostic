import { chmod, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { launchdManager } from "./daemon-service-launchd.js";
import type {
  ServiceDeps,
  ServiceManager,
  ServicePlatform,
  ServiceSpec,
} from "./daemon-service-manager.js";
import { systemdManager } from "./daemon-service-systemd.js";
import { errorMessage, ServiceError } from "./error.js";

export type ServiceProbe = {
  platform: ServicePlatform | null;
  file: string | null;
  installed: boolean;
  loaded: boolean;
  pid: number | null;
  /** The AGNOSTIC_HOME the installed unit runs the daemon with; null when none is installed. */
  home: string | null;
};

const MANAGERS: Record<ServicePlatform, ServiceManager> = {
  launchd: launchdManager,
  systemd: systemdManager,
};

/** The one place a platform name is matched; Windows and the rest have no service in agn. */
export function servicePlatform(platform: NodeJS.Platform): ServicePlatform | null {
  switch (platform) {
    case "darwin":
      return "launchd";
    case "linux":
      return "systemd";
    default:
      return null;
  }
}

/** What `agn daemon status` and `agn doctor` call the unit: the launchd label or the systemd unit. */
export function serviceName(platform: ServicePlatform): string {
  return MANAGERS[platform].name;
}

export function serviceFile(userHome: string, platform: ServicePlatform): string {
  return MANAGERS[platform].file(userHome);
}

export function renderService(platform: ServicePlatform, spec: ServiceSpec): string {
  return MANAGERS[platform].render(spec);
}

export function serviceCommands(
  platform: ServicePlatform,
  deps: Pick<ServiceDeps, "uid" | "userHome">,
): string[] {
  return MANAGERS[platform].commands(deps);
}

/** The manager is asked only when the unit file exists, so a machine without one runs nothing. */
export async function probeService(deps: ServiceDeps): Promise<ServiceProbe> {
  const platform = servicePlatform(deps.platform);
  if (platform === null) {
    return { platform, file: null, installed: false, loaded: false, pid: null, home: null };
  }
  const manager = MANAGERS[platform];
  const file = manager.file(deps.userHome);
  const text = await readUnit(file);
  if (text === null) {
    return { platform, file, installed: false, loaded: false, pid: null, home: null };
  }
  const { loaded, pid } = await manager.status(deps);
  return { platform, file, installed: true, loaded, pid, home: manager.home(text) };
}

/** Only a missing file means "not installed"; a file agn cannot read is a problem to report. */
async function readUnit(file: string): Promise<string | null> {
  try {
    return await readFile(file, "utf8");
  } catch (cause) {
    if (cause instanceof Error && "code" in cause && cause.code === "ENOENT") {
      return null;
    }
    throw new ServiceError(`cannot read ${file}: ${errorMessage(cause)}`, {
      code: "service-file-unreadable",
      hint: `Check the permissions of ${file}, or remove it and run \`agn daemon install\`.`,
      cause,
    });
  }
}

/**
 * Whether the installed service runs the daemon for this state directory. A unit installed for
 * the user's own home is not the one to start for a test's or a second `AGNOSTIC_HOME`. Both
 * sides are resolved through symlinks, so `/var/...` and `/private/var/...` are one home.
 */
export async function serviceServesHome(probe: ServiceProbe, home: string): Promise<boolean> {
  if (!probe.installed || probe.home === null) {
    return false;
  }
  return (await canonical(probe.home)) === (await canonical(home));
}

/** A home that does not exist yet has no symlinks to follow; its resolved spelling is the answer. */
async function canonical(path: string): Promise<string> {
  return realpath(path).catch(() => resolve(path));
}

/** The file holds the user's PATH, so it is theirs alone to read. */
export async function writeService(deps: ServiceDeps, spec: ServiceSpec): Promise<string> {
  const manager = serviceManager(deps.platform);
  const file = manager.file(deps.userHome);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, manager.render(spec), { mode: 0o600 });
  // writeFile's mode applies only when it creates the file; a reinstall rewrites an existing one.
  await chmod(file, 0o600);
  return file;
}

export async function loadService(deps: ServiceDeps): Promise<void> {
  await serviceManager(deps.platform).load(deps);
}

/**
 * A unit that is not loaded is already where unload would leave it. The manager is asked even
 * when the file is gone: a job left loaded after its file was deleted by hand still runs.
 */
export async function unloadService(deps: ServiceDeps): Promise<void> {
  const manager = serviceManager(deps.platform);
  if ((await manager.status(deps)).loaded) {
    await manager.unload(deps);
  }
}

/** A loaded unit is started (`replace` restarts it); one that is not loaded is loaded, which starts it. */
export async function startService(
  deps: ServiceDeps,
  opts: { replace?: boolean } = {},
): Promise<void> {
  const manager = serviceManager(deps.platform);
  if ((await manager.status(deps)).loaded) {
    await manager.start(deps, opts.replace === true);
    return;
  }
  await manager.load(deps);
}

export async function removeService(deps: ServiceDeps): Promise<void> {
  const manager = serviceManager(deps.platform);
  await rm(manager.file(deps.userHome), { force: true });
  await manager.afterRemove(deps);
}

/** The manager for this machine, or `service-unsupported` before anything is written or run. */
export function serviceManager(platform: NodeJS.Platform): ServiceManager {
  const known = servicePlatform(platform);
  if (known === null) {
    throw new ServiceError(`agn has no login service for ${platform}`, {
      code: "service-unsupported",
      hint: "Run `agn daemon start` from a terminal instead.",
    });
  }
  return MANAGERS[known];
}
