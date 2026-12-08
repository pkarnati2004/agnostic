import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type AgnosticPaths,
  agnosticPaths,
  isProcessAlive,
  renderService,
  type ServiceDeps,
  serviceFile,
} from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DaemonError } from "./error.js";
import { restartDaemon, startDaemon } from "./lifecycle.js";
import { type FakeAgnd, fakeAgnd, fakeLaunchctl } from "./test-fake-agnd.js";

// A spawn would fail on this argv, so a passing start proves the service manager started agnd.
const ENTRY = ["/nonexistent/node", "/nonexistent/agnd.js"];

let userHome: string;
let paths: AgnosticPaths;
const fakes: FakeAgnd[] = [];

beforeEach(async () => {
  userHome = await mkdtemp(join(tmpdir(), "agn-life-svc-"));
  paths = agnosticPaths(join(userHome, ".agnostic"));
  await mkdir(paths.home, { recursive: true });
});

afterEach(async () => {
  for (const fake of fakes.splice(0)) {
    await fake.close();
  }
  await rm(userHome, { recursive: true, force: true });
});

/** An installed plist for `home`, and a launchctl that records and starts fakes. */
async function installed(home: string, loaded: boolean) {
  const file = serviceFile(userHome, "launchd");
  await mkdir(join(file, ".."), { recursive: true });
  const spec = {
    argv: [...ENTRY, "run"],
    env: { PATH: "/usr/bin", HOME: userHome, AGNOSTIC_HOME: home },
    logFile: join(paths.logs, "agnd.log"),
    workingDirectory: userHome,
  };
  await writeFile(file, renderService("launchd", spec));
  const ctl = fakeLaunchctl(paths, { loaded });
  const deps: ServiceDeps = { userHome, platform: "darwin", uid: 501, run: ctl.run };
  return { ...ctl, deps };
}

describe("startDaemon with a login service", () => {
  it("kickstarts a loaded job instead of spawning", async () => {
    const { deps, calls, started } = await installed(paths.home, true);
    const info = await startDaemon({ home: paths.home, entry: ENTRY, deps });
    fakes.push(...started);
    expect(info.pid).toBe(started[0]?.pid);
    expect(calls).toContainEqual(["launchctl", "kickstart", "gui/501/dev.agnostic.agnd"]);
  });

  it("bootstraps a job that is installed but not loaded", async () => {
    const { deps, calls, started } = await installed(paths.home, false);
    await startDaemon({ home: paths.home, entry: ENTRY, deps });
    fakes.push(...started);
    expect(calls.map((call) => call[1])).toContain("bootstrap");
  });

  it("refuses --port while installed, before running anything", async () => {
    const { deps, calls } = await installed(paths.home, true);
    const error = await startDaemon({ home: paths.home, port: 7500, entry: ENTRY, deps }).catch(
      (cause: unknown) => cause,
    );
    expect((error as DaemonError).code).toBe("service-port-fixed");
    expect((error as DaemonError).hint).toContain("agn daemon install --port 7500");
    expect(calls.map((call) => call[1])).toEqual(["print"]);
    const restart = restartDaemon({ home: paths.home, port: 7500, entry: ENTRY, deps });
    await expect(restart).rejects.toMatchObject({ code: "service-port-fixed" });
  });

  it("restarts through kickstart -k and waits for the new pid", async () => {
    const { deps, calls, started } = await installed(paths.home, true);
    const first = await startDaemon({ home: paths.home, entry: ENTRY, deps });
    const second = await restartDaemon({ home: paths.home, entry: ENTRY, deps });
    fakes.push(...started);
    expect(second.pid).not.toBe(first.pid);
    expect(calls).toContainEqual(["launchctl", "kickstart", "-k", "gui/501/dev.agnostic.agnd"]);
  });

  it("leaves a unit installed for another home alone and spawns as before", async () => {
    const { deps, calls } = await installed(join(userHome, "elsewhere"), true);
    // The spawn runs on an argv that does not exist, so the daemon that answers is a fake that
    // appears after startDaemon has cleared daemon.json; this keeps the test off the 5 s health wait.
    const starting = startDaemon({ home: paths.home, port: 7500, entry: ENTRY, deps });
    await new Promise((done) => setTimeout(done, 400));
    const fake = await fakeAgnd(paths);
    fakes.push(fake);
    expect((await starting).pid).toBe(fake.pid);
    // Only the probe ran: no kickstart, no bootstrap, and --port was not refused.
    expect(calls.map((call) => call[1])).toEqual(["print"]);
  });

  it("restarts --force by killing the daemon, then starting through the manager", async () => {
    const { deps, calls, started } = await installed(paths.home, true);
    const terminal = await fakeAgnd(paths);
    fakes.push(terminal);
    const info = await restartDaemon({ home: paths.home, force: true, entry: ENTRY, deps });
    fakes.push(...started);
    expect(isProcessAlive(terminal.pid)).toBe(false);
    expect(info.pid).toBe(started[0]?.pid);
    expect(calls.map((call) => call[1])).toContain("kickstart");
    expect(calls).not.toContainEqual(["launchctl", "kickstart", "-k", "gui/501/dev.agnostic.agnd"]);
  });
});
