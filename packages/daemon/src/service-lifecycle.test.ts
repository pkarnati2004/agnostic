import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type AgnosticPaths,
  agnosticPaths,
  isProcessAlive,
  readDaemonInfo,
  type ServiceDeps,
  ServiceError,
  serviceFile,
} from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readDaemonConfig } from "./daemon-config.js";
import type { DaemonError } from "./error.js";
import {
  dryRunService,
  installService,
  serviceEnv,
  serviceReport,
  uninstallService,
} from "./service-lifecycle.js";
import { type FakeAgnd, fakeAgnd, fakeLaunchctl } from "./test-fake-agnd.js";

// Never run: the fake launchctl starts a fake agnd, so a spawn here would be the bug.
const ENTRY = ["/nonexistent/node", "/nonexistent/agnd.js"];
const ENV = { PATH: "/usr/bin", HOME: "/Users/dev", ANTHROPIC_API_KEY: "sk-ant-secret" };

let userHome: string;
let paths: AgnosticPaths;
const fakes: FakeAgnd[] = [];

beforeEach(async () => {
  userHome = await mkdtemp(join(tmpdir(), "agn-svc-life-"));
  paths = agnosticPaths(join(userHome, ".agnostic"));
  await mkdir(paths.home, { recursive: true });
});

afterEach(async () => {
  for (const fake of fakes.splice(0)) {
    await fake.close();
  }
  await rm(userHome, { recursive: true, force: true });
});

function launchd(loaded = false) {
  const ctl = fakeLaunchctl(paths, { loaded });
  const deps: ServiceDeps = { userHome, platform: "darwin", uid: 501, run: ctl.run };
  return { ...ctl, deps };
}

function install(deps: ServiceDeps, port?: number) {
  const extra = port === undefined ? {} : { port };
  return installService({ home: paths.home, entry: ENTRY, env: ENV, deps, ...extra });
}

describe("serviceEnv", () => {
  it("keeps PATH, HOME, LANG and AGNOSTIC_HOME and nothing else", () => {
    expect(
      serviceEnv({ PATH: "/p", HOME: "/h", LANG: "C", AGNOSTIC_HOME: "/a", OPENAI_API_KEY: "k" }),
    ).toEqual({ PATH: "/p", HOME: "/h", LANG: "C", AGNOSTIC_HOME: "/a" });
    expect(Object.keys(serviceEnv({ HOME: "/h" }))).toEqual(["PATH", "HOME"]);
  });
});

describe("dryRunService", () => {
  it("shows the file and the commands and writes and runs nothing", () => {
    const { deps, calls } = launchd();
    const plan = dryRunService({ home: paths.home, entry: ENTRY, env: ENV, deps });
    expect(plan.file).toBe(serviceFile(userHome, "launchd"));
    expect(plan.text).toContain("<string>/nonexistent/agnd.js</string>\n    <string>run</string>");
    expect(plan.text).toContain(`<string>${paths.home}</string>`);
    expect(plan.text).not.toContain("API_KEY");
    expect(plan.commands[1]).toBe(`launchctl bootstrap gui/501 ${plan.file}`);
    expect(existsSync(plan.file)).toBe(false);
    expect(calls).toEqual([]);
  });

  it("refuses a platform with no service manager", () => {
    const deps: ServiceDeps = { userHome, platform: "win32", uid: 0, run: launchd().run };
    expect(() => dryRunService({ entry: ENTRY, env: ENV, deps })).toThrow(ServiceError);
  });
});

describe("installService", () => {
  it("writes the unit, loads it and waits for the daemon it starts", async () => {
    const { deps, calls, started } = launchd();
    const result = await install(deps);
    fakes.push(...started);
    expect(result.file).toBe(serviceFile(userHome, "launchd"));
    expect(result.stoppedPid).toBeNull();
    expect(result.info.pid).toBe(started[0]?.pid);
    expect(calls.filter((call) => call[1] !== "print")).toEqual([
      ["launchctl", "bootstrap", "gui/501", result.file],
    ]);
    expect(await readFile(result.file, "utf8")).not.toContain("API_KEY");
  });

  it("stops a daemon started from a terminal first and reports its pid", async () => {
    const terminal = await fakeAgnd(paths);
    fakes.push(terminal);
    const { deps, started } = launchd();
    const result = await install(deps);
    fakes.push(...started);
    expect(result.stoppedPid).toBe(terminal.pid);
    await new Promise((done) => setTimeout(done, 100));
    expect(isProcessAlive(terminal.pid)).toBe(false);
    expect(result.info.pid).not.toBe(terminal.pid);
  });

  it("refuses a daemon for another home on the port and writes nothing", async () => {
    const other = await fakeAgnd(agnosticPaths(join(userHome, "other")));
    fakes.push(other);
    await writeFile(
      paths.daemon,
      JSON.stringify({ pid: other.pid, port: other.port, startedAt: new Date().toISOString() }),
    );
    const { deps, calls } = launchd();
    const error = await install(deps).catch((cause: unknown) => cause);
    expect((error as DaemonError).code).toBe("daemon-foreign-port");
    expect(existsSync(serviceFile(userHome, "launchd"))).toBe(false);
    expect(calls).toEqual([]);
    expect(isProcessAlive(other.pid)).toBe(true);
  });

  it("writes --port to config.yaml", async () => {
    const { deps, started } = launchd();
    await install(deps, 7500);
    fakes.push(...started);
    expect((await readDaemonConfig(paths)).port).toBe(7500);
  });

  it("reinstalls over its own loaded service by unloading, not by signalling", async () => {
    const first = launchd();
    await install(first.deps);
    fakes.push(...first.started);
    const again = fakeLaunchctl(paths, { loaded: true });
    again.started.push(...first.started);
    const result = await install({ ...first.deps, run: again.run });
    fakes.push(...again.started);
    expect(result.stoppedPid).toBeNull();
    expect(again.calls.filter((call) => call[1] !== "print").map((call) => call[1])).toEqual([
      "bootout",
      "bootstrap",
    ]);
  });
});

describe("uninstallService", () => {
  it("refuses when nothing is installed", async () => {
    const error = await uninstallService({ home: paths.home, deps: launchd().deps }).catch(
      (cause: unknown) => cause,
    );
    expect(error).toBeInstanceOf(ServiceError);
    expect((error as ServiceError).code).toBe("service-not-installed");
  });

  it("boots the job out, removes the file and the dead daemon's daemon.json", async () => {
    const { deps, calls, started } = launchd();
    const { file } = await install(deps);
    fakes.push(...started);
    expect(await uninstallService({ home: paths.home, deps })).toEqual({ file });
    expect(existsSync(file)).toBe(false);
    expect(calls.at(-1)).toEqual(["launchctl", "bootout", "gui/501/dev.agnostic.agnd"]);
    expect(await readDaemonInfo(paths)).toBeNull();
  });
});

describe("serviceReport", () => {
  it("says whether the manager's pid is the daemon asking", async () => {
    const { deps, started } = launchd();
    const { file, info } = await install(deps);
    fakes.push(...started);
    const report = await serviceReport(deps, info.pid);
    expect(report).toEqual({
      platform: "launchd",
      installed: true,
      file,
      loaded: true,
      runsThisDaemon: true,
    });
    expect((await serviceReport(deps, 1)).runsThisDaemon).toBe(false);
  });
});
