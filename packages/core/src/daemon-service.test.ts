import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  loadService,
  probeService,
  removeService,
  renderService,
  serviceCommands,
  serviceFile,
  serviceServesHome,
  startService,
  unloadService,
  writeService,
} from "./daemon-service.js";
import type { ServiceDeps, ServiceSpec } from "./daemon-service-manager.js";
import { ProcessError, ServiceError } from "./error.js";
import type { RunResult } from "./process.js";

let userHome: string;

beforeEach(async () => {
  userHome = await mkdtemp(join(tmpdir(), "agn-service-"));
});

afterEach(() => rm(userHome, { recursive: true, force: true }));

const SPEC: ServiceSpec = {
  argv: ["/usr/bin/node", "/agnd.js", "run"],
  env: { PATH: "/usr/bin", HOME: "/h", AGNOSTIC_HOME: "/h/.agnostic" },
  logFile: "/h/.agnostic/logs/agnd.log",
  workingDirectory: "/h",
};

/** A launchctl or systemctl that only records: `answers` maps a subcommand to stdout or a failure. */
function fakeDeps(
  platform: NodeJS.Platform,
  answers: Record<string, string | "fail"> = {},
): { deps: ServiceDeps; calls: string[][] } {
  const calls: string[][] = [];
  const run = async (command: string, args: string[] = []): Promise<RunResult> => {
    calls.push([command, ...args]);
    const sub = args.find((arg) => !arg.startsWith("-")) ?? "";
    const answer = answers[sub] ?? "";
    if (answer === "fail") {
      throw new ProcessError(`${command} exited with code 113`, {
        code: "process-failed",
        command,
        args,
        exitCode: 113,
        stderr: "Could not find service",
      });
    }
    return { stdout: answer, stderr: "", exitCode: 0, durationMs: 1 };
  };
  return { deps: { userHome, platform, uid: 501, run }, calls };
}

async function installFile(platform: "launchd" | "systemd"): Promise<string> {
  const file = serviceFile(userHome, platform);
  await mkdir(join(file, ".."), { recursive: true });
  await writeFile(file, renderService(platform, SPEC));
  return file;
}

describe("probeService", () => {
  it("runs nothing when no unit file exists", async () => {
    const { deps, calls } = fakeDeps("darwin");
    expect(await probeService(deps)).toEqual({
      platform: "launchd",
      file: serviceFile(userHome, "launchd"),
      installed: false,
      loaded: false,
      pid: null,
      home: null,
    });
    expect(calls).toEqual([]);
  });

  it("answers null platform on win32 and runs nothing", async () => {
    const { deps, calls } = fakeDeps("win32");
    expect(await probeService(deps)).toMatchObject({ platform: null, installed: false });
    expect(calls).toEqual([]);
  });

  it("reads a loaded launchd job's pid and the unit's home", async () => {
    await installFile("launchd");
    const { deps, calls } = fakeDeps("darwin", { print: "state = running\n\tpid = 812\n" });
    const probe = await probeService(deps);
    expect(probe).toMatchObject({ installed: true, loaded: true, pid: 812, home: "/h/.agnostic" });
    expect(calls).toEqual([["launchctl", "print", "gui/501/dev.agnostic.agnd"]]);
    expect(await serviceServesHome(probe, "/h/.agnostic")).toBe(true);
    expect(await serviceServesHome(probe, "/tmp/other")).toBe(false);
  });

  it("calls a job launchctl print does not know not loaded", async () => {
    await installFile("launchd");
    const { deps } = fakeDeps("darwin", { print: "fail" });
    expect(await probeService(deps)).toMatchObject({ installed: true, loaded: false, pid: null });
  });

  it("reads systemd's MainPID and states", async () => {
    await installFile("systemd");
    const { deps, calls } = fakeDeps("linux", {
      show: "MainPID=0\nActiveState=inactive\nUnitFileState=enabled",
    });
    expect(await probeService(deps)).toMatchObject({ loaded: true, pid: null });
    expect(calls).toEqual([
      [
        "systemctl",
        "--user",
        "show",
        "agnd.service",
        "-p",
        "MainPID",
        "-p",
        "ActiveState",
        "-p",
        "UnitFileState",
      ],
    ]);
  });
});

describe("writeService and removeService", () => {
  it("writes the unit under the given home with mode 0600, also over an existing file", async () => {
    const { deps } = fakeDeps("darwin");
    const file = await installFile("launchd");
    await writeFile(file, "old", { mode: 0o644 });
    expect(await writeService(deps, SPEC)).toBe(file);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    await removeService(deps);
    await expect(stat(file)).rejects.toThrow();
  });

  it("refuses an unsupported platform before writing", async () => {
    const { deps } = fakeDeps("win32");
    const error = await writeService(deps, SPEC).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(ServiceError);
    expect((error as ServiceError).code).toBe("service-unsupported");
  });
});

describe("the manager commands", () => {
  it("bootstraps, boots out and kickstarts under the user's gui domain", async () => {
    const file = await installFile("launchd");
    const { deps, calls } = fakeDeps("darwin", { print: "pid = 9" });
    await loadService(deps);
    await unloadService(deps);
    await startService(deps);
    await startService(deps, { replace: true });
    expect(calls.filter((call) => call[1] !== "print")).toEqual([
      ["launchctl", "bootstrap", "gui/501", file],
      ["launchctl", "bootout", "gui/501/dev.agnostic.agnd"],
      ["launchctl", "kickstart", "gui/501/dev.agnostic.agnd"],
      ["launchctl", "kickstart", "-k", "gui/501/dev.agnostic.agnd"],
    ]);
  });

  it("loads an unloaded job instead of kickstarting it, and leaves it unloaded on unload", async () => {
    const file = await installFile("launchd");
    const { deps, calls } = fakeDeps("darwin", { print: "fail" });
    await unloadService(deps);
    await startService(deps);
    expect(calls.filter((call) => call[1] !== "print")).toEqual([
      ["launchctl", "bootstrap", "gui/501", file],
    ]);
  });

  it("reloads, enables, disables, starts and restarts the systemd user unit", async () => {
    await installFile("systemd");
    const { deps, calls } = fakeDeps("linux", { show: "MainPID=5\nActiveState=active" });
    await loadService(deps);
    await unloadService(deps);
    await startService(deps);
    await startService(deps, { replace: true });
    expect(calls.filter((call) => call[2] !== "show")).toEqual([
      ["systemctl", "--user", "daemon-reload"],
      ["systemctl", "--user", "enable", "--now", "agnd.service"],
      ["systemctl", "--user", "disable", "--now", "agnd.service"],
      ["systemctl", "--user", "start", "agnd.service"],
      ["systemctl", "--user", "restart", "agnd.service"],
    ]);
  });

  it("turns a refusal into service-ctl-failed with the stderr in the message", async () => {
    await installFile("launchd");
    const { deps } = fakeDeps("darwin", { bootstrap: "fail" });
    const error = await loadService(deps).catch((cause: unknown) => cause);
    expect((error as ServiceError).code).toBe("service-ctl-failed");
    expect((error as ServiceError).message).toContain("exited with code 113");
  });

  it("boots out a job left loaded after its plist was deleted by hand", async () => {
    const { deps, calls } = fakeDeps("darwin", { print: "\tpid = 9\n" });
    await unloadService(deps);
    expect(calls).toEqual([
      ["launchctl", "print", "gui/501/dev.agnostic.agnd"],
      ["launchctl", "bootout", "gui/501/dev.agnostic.agnd"],
    ]);
  });

  it("reloads systemd after the unit file is removed, and runs nothing more for launchd", async () => {
    await installFile("systemd");
    const linux = fakeDeps("linux");
    await removeService(linux.deps);
    expect(linux.calls.at(-1)).toEqual(["systemctl", "--user", "daemon-reload"]);
    await installFile("launchd");
    const darwin = fakeDeps("darwin");
    await removeService(darwin.deps);
    expect(darwin.calls).toEqual([]);
  });

  it("lists what a dry run would run", () => {
    expect(serviceCommands("launchd", { uid: 501, userHome: "/h" })).toEqual([
      "launchctl bootout gui/501/dev.agnostic.agnd",
      "launchctl bootstrap gui/501 /h/Library/LaunchAgents/dev.agnostic.agnd.plist",
    ]);
    expect(serviceCommands("systemd", { uid: 501, userHome: "/h" })).toEqual([
      "systemctl --user disable --now agnd.service",
      "systemctl --user daemon-reload",
      "systemctl --user enable --now agnd.service",
    ]);
  });
});
