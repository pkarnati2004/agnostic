import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type AgnosticPaths, agnosticPaths, type ServiceDeps, serviceFile } from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readDaemonConfig } from "./daemon-config.js";
import type { DaemonError } from "./error.js";
import { waitForDaemon } from "./lifecycle.js";
import { dryRunService, installService, uninstallService } from "./service-lifecycle.js";
import { type FakeAgnd, fakeAgnd, fakeLaunchctl } from "./test-fake-agnd.js";

const ENTRY = ["/nonexistent/node", "/nonexistent/agnd.js"];
const ENV = { PATH: "/usr/bin", HOME: "/Users/dev", OPENAI_API_KEY: "sk-secret" };

let userHome: string;
let paths: AgnosticPaths;
const fakes: FakeAgnd[] = [];

beforeEach(async () => {
  userHome = await mkdtemp(join(tmpdir(), "agn-svc-edges-"));
  paths = agnosticPaths(join(userHome, ".agnostic"));
  await mkdir(paths.logs, { recursive: true });
});

afterEach(async () => {
  vi.restoreAllMocks();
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

describe("installService", () => {
  it("keeps the other keys of config.yaml when it writes --port", async () => {
    await writeFile(paths.config, "port: 7439\neditor: cursor\n");
    const { deps, started } = launchd();
    await installService({ home: paths.home, port: 7500, entry: ENTRY, env: ENV, deps });
    fakes.push(...started);
    expect(await readDaemonConfig(paths)).toMatchObject({ port: 7500, editor: "cursor" });
  });

  it("leaves config.yaml alone when no port is given", async () => {
    const { deps, started } = launchd();
    await installService({ home: paths.home, entry: ENTRY, env: ENV, deps });
    fakes.push(...started);
    expect(existsSync(paths.config)).toBe(false);
  });

  it("sends SIGTERM to a terminal daemon and to no other pid", async () => {
    const terminal = await fakeAgnd(paths);
    fakes.push(terminal);
    const kill = vi.spyOn(process, "kill");
    const { deps, started } = launchd();
    await installService({ home: paths.home, entry: ENTRY, env: ENV, deps });
    fakes.push(...started);
    const sigterms = kill.mock.calls.filter(([, signal]) => signal === "SIGTERM");
    expect(sigterms.map(([pid]) => pid)).toEqual([terminal.pid]);
  });

  it("sends no signal to the service's own daemon when it reinstalls", async () => {
    const first = launchd();
    await installService({ home: paths.home, entry: ENTRY, env: ENV, deps: first.deps });
    fakes.push(...first.started);
    const again = fakeLaunchctl(paths, { loaded: true });
    again.started.push(...first.started);
    const kill = vi.spyOn(process, "kill");
    await installService({
      home: paths.home,
      entry: ENTRY,
      env: ENV,
      deps: { ...first.deps, run: again.run },
    });
    fakes.push(...again.started.slice(first.started.length));
    const sigterms = kill.mock.calls.filter(([, signal]) => signal === "SIGTERM");
    expect(sigterms).toEqual([]);
  });

  it("removes a stale daemon.json and installs", async () => {
    await writeFile(paths.daemon, JSON.stringify({ pid: 2 ** 22 - 1, port: 1, startedAt: "x" }));
    const { deps, started } = launchd();
    const result = await installService({ home: paths.home, entry: ENTRY, env: ENV, deps });
    fakes.push(...started);
    expect(result.stoppedPid).toBeNull();
    expect(result.info.pid).toBe(started[0]?.pid);
  });

  it("refuses an unsupported platform before it stops or writes anything", async () => {
    const terminal = await fakeAgnd(paths);
    fakes.push(terminal);
    const deps: ServiceDeps = { ...launchd().deps, platform: "win32" };
    const error = await installService({ home: paths.home, entry: ENTRY, env: ENV, deps }).catch(
      (cause: unknown) => cause,
    );
    expect(error).toMatchObject({ code: "service-unsupported" });
    expect(await readFile(paths.daemon, "utf8")).toContain(String(terminal.pid));
  });
});

describe("dryRunService", () => {
  it("lists the unload before the load, for launchd and systemd", () => {
    const base = launchd().deps;
    const darwin = dryRunService({ entry: ENTRY, env: ENV, deps: base, home: paths.home });
    expect(darwin.commands.map((command) => command.split(" ")[1])).toEqual([
      "bootout",
      "bootstrap",
    ]);
    const linux = dryRunService({
      entry: ENTRY,
      env: ENV,
      deps: { ...base, platform: "linux" },
      home: paths.home,
    });
    expect(linux.commands).toEqual([
      "systemctl --user disable --now agnd.service",
      "systemctl --user daemon-reload",
      "systemctl --user enable --now agnd.service",
    ]);
    expect(linux.text).toContain("WantedBy=default.target");
    expect(linux.text).not.toContain("API_KEY");
    expect(existsSync(linux.file)).toBe(false);
  });
});

describe("uninstallService", () => {
  it("deletes the unit without a bootout when it is installed but not loaded", async () => {
    const { deps, calls } = launchd(false);
    const file = serviceFile(userHome, "launchd");
    await mkdir(join(file, ".."), { recursive: true });
    await writeFile(file, "<plist/>");
    await uninstallService({ home: paths.home, deps });
    expect(existsSync(file)).toBe(false);
    // Only status reads: nothing is booted out, and nothing is started.
    expect(new Set(calls.map((call) => call[1]))).toEqual(new Set(["print"]));
  });

  it("keeps the log and config.yaml", async () => {
    await writeFile(paths.config, "port: 7500\n");
    await writeFile(join(paths.logs, "agnd.log"), "started\n");
    const { deps, started } = launchd();
    await installService({ home: paths.home, entry: ENTRY, env: ENV, deps });
    fakes.push(...started);
    await uninstallService({ home: paths.home, deps });
    expect(await readFile(paths.config, "utf8")).toBe("port: 7500\n");
    expect(await readFile(join(paths.logs, "agnd.log"), "utf8")).toBe("started\n");
  });

  it("refuses an unsupported platform", async () => {
    const deps: ServiceDeps = { ...launchd().deps, platform: "win32" };
    await expect(uninstallService({ home: paths.home, deps })).rejects.toMatchObject({
      code: "service-unsupported",
    });
  });
});

describe("waitForDaemon", () => {
  it("gives up with daemon-start-failed and the log's last lines", async () => {
    const lines = Array.from({ length: 30 }, (_unused, n) => `line ${n}`);
    await writeFile(join(paths.logs, "agnd.log"), `${lines.join("\n")}\n`);
    const error = await waitForDaemon(paths, { timeoutMs: 150 }).catch((cause: unknown) => cause);
    expect((error as DaemonError).code).toBe("daemon-start-failed");
    expect((error as DaemonError).message).toContain("line 29");
    expect((error as DaemonError).message).not.toContain("line 5\n");
    expect((error as DaemonError).hint).toContain("agnd.log");
  });
});
