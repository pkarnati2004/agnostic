import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { probeService, renderService, serviceFile, serviceServesHome } from "./daemon-service.js";
import type { ServiceDeps, ServiceSpec } from "./daemon-service-manager.js";
import type { RunResult } from "./process.js";

let userHome: string;

beforeEach(async () => {
  userHome = await mkdtemp(join(tmpdir(), "agn-probe-"));
});

afterEach(() => rm(userHome, { recursive: true, force: true }));

function spec(home: string): ServiceSpec {
  return {
    argv: ["/usr/bin/node", "/agnd.js", "run"],
    env: { PATH: "/usr/bin", HOME: "/h", AGNOSTIC_HOME: home },
    logFile: join(home, "logs", "agnd.log"),
    workingDirectory: "/h",
  };
}

async function install(platform: "launchd" | "systemd", home: string): Promise<void> {
  const file = serviceFile(userHome, platform);
  await mkdir(join(file, ".."), { recursive: true });
  await writeFile(file, renderService(platform, spec(home)));
}

function deps(platform: NodeJS.Platform, stdout: string): ServiceDeps {
  const run = async (): Promise<RunResult> => ({ stdout, stderr: "", exitCode: 0, durationMs: 1 });
  return { userHome, platform, uid: 501, run };
}

/** The shape `launchctl print gui/<uid>/<label>` prints: a top-level block, nested blocks after. */
const PRINT_RUNNING = [
  "gui/501/dev.agnostic.agnd = {",
  "\tactive count = 1",
  "\tpath = /Users/dev/Library/LaunchAgents/dev.agnostic.agnd.plist",
  "\ttype = LaunchAgent",
  "\tstate = running",
  "",
  "\tprogram = /usr/bin/node",
  "\targuments = {",
  "\t\t/usr/bin/node",
  "\t\t/agnd.js",
  "\t\trun",
  "\t}",
  "",
  "\tproperties = keepalive | runatload | inferred program",
  "\tpid = 812",
  "\timmediate reason = speculative",
  "\tevent triggers = {",
  "\t}",
  "}",
  "",
].join("\n");

describe("probeService against launchctl print", () => {
  it("reads the top-level pid of a running job", async () => {
    await install("launchd", "/h/.agnostic");
    expect(await probeService(deps("darwin", PRINT_RUNNING))).toMatchObject({
      loaded: true,
      pid: 812,
    });
  });

  it("reads null for a loaded job that is not running", async () => {
    await install("launchd", "/h/.agnostic");
    const waiting = PRINT_RUNNING.replace("state = running", "state = waiting").replace(
      "\tpid = 812\n",
      "",
    );
    expect(await probeService(deps("darwin", waiting))).toMatchObject({ loaded: true, pid: null });
  });

  it("takes the top-level pid when a nested block prints a pid = line before it", async () => {
    await install("launchd", "/h/.agnostic");
    const nested = PRINT_RUNNING.replace(
      "\tstate = running\n",
      "\tstate = running\n\tendpoints = {\n\t\tpid = 4242\n\t}\n",
    );
    expect(nested.indexOf("pid = 4242")).toBeLessThan(nested.indexOf("pid = 812"));
    expect(await probeService(deps("darwin", nested))).toMatchObject({ loaded: true, pid: 812 });
  });
});

describe("which home a unit serves", () => {
  it("is ours when the unit's AGNOSTIC_HOME is this home, however it is spelled", async () => {
    await install("launchd", "/h/.agnostic");
    const probe = await probeService(deps("darwin", ""));
    expect(probe.home).toBe("/h/.agnostic");
    expect(await serviceServesHome(probe, "/h/.agnostic")).toBe(true);
    expect(await serviceServesHome(probe, "/h/.agnostic/")).toBe(true);
    expect(await serviceServesHome(probe, "/h/other")).toBe(false);
  });

  it("is not ours for a unit installed for another home", async () => {
    await install("systemd", "/h/.agnostic");
    const probe = await probeService(deps("linux", "MainPID=0\nActiveState=inactive"));
    expect(probe).toMatchObject({ installed: true, home: "/h/.agnostic" });
    expect(await serviceServesHome(probe, "/tmp/agn-test-home")).toBe(false);
  });

  it("is not installed, so not ours, when there is no unit", async () => {
    const probe = await probeService(deps("linux", ""));
    expect(probe).toMatchObject({ installed: false, home: null });
    expect(await serviceServesHome(probe, "/h/.agnostic")).toBe(false);
  });

  it("is ours when the home is reached through a symlink, as /var is /private/var", async () => {
    const real = join(userHome, "real-home");
    const linked = join(userHome, "linked-home");
    await mkdir(real);
    await symlink(real, linked);
    await install("launchd", linked);
    const probe = await probeService(deps("darwin", ""));
    expect(await serviceServesHome(probe, real)).toBe(true);
    expect(await serviceServesHome(probe, linked)).toBe(true);
  });

  it("reports a unit file it cannot read instead of calling it not installed", async () => {
    await mkdir(serviceFile(userHome, "launchd"), { recursive: true });
    await expect(probeService(deps("darwin", ""))).rejects.toMatchObject({
      code: "service-file-unreadable",
    });
  });

  it("is not ours when the unit names no AGNOSTIC_HOME", async () => {
    const file = serviceFile(userHome, "launchd");
    await mkdir(join(file, ".."), { recursive: true });
    await writeFile(file, "<plist/>");
    const probe = await probeService(deps("darwin", ""));
    expect(probe).toMatchObject({ installed: true, home: null });
    expect(await serviceServesHome(probe, "/h/.agnostic")).toBe(false);
  });
});
