import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type AgnosticPaths,
  agnosticPaths,
  type RunResult,
  type ServiceDeps,
  serviceFile,
  writeService,
} from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  dryRunService,
  type InstallResult,
  installService,
  uninstallService,
} from "./service-lifecycle.js";
import { type FakeAgnd, fakeAgnd } from "./test-fake-agnd.js";

const ENTRY = ["/nonexistent/node", "/nonexistent/agnd.js"];
const ENV = { PATH: "/usr/bin", HOME: "/Users/dev" };

let userHome: string;
let paths: AgnosticPaths;
const fakes: FakeAgnd[] = [];

beforeEach(async () => {
  userHome = await mkdtemp(join(tmpdir(), "agn-svc-guards-"));
  paths = agnosticPaths(join(userHome, ".agnostic"));
  await mkdir(paths.logs, { recursive: true });
});

afterEach(async () => {
  for (const fake of fakes.splice(0)) {
    await fake.close();
  }
  await rm(userHome, { recursive: true, force: true });
});

/** A launchctl that records and answers; `onBootstrap` is what the manager does on load. */
function launchctl(opts: { pid?: () => number | undefined; onBootstrap?: () => void } = {}) {
  const calls: string[][] = [];
  const run = async (command: string, args: string[] = []): Promise<RunResult> => {
    calls.push([command, ...args]);
    if (args[0] === "bootstrap") {
      opts.onBootstrap?.();
    }
    const pid = opts.pid?.();
    const stdout = args[0] === "print" && pid !== undefined ? `\tpid = ${pid}\n` : "";
    return { stdout, stderr: "", exitCode: 0, durationMs: 1 };
  };
  const deps: ServiceDeps = { userHome, platform: "darwin", uid: 501, run };
  return { deps, calls };
}

function unitFor(deps: ServiceDeps, home: string): Promise<string> {
  const spec = { argv: ENTRY, env: { AGNOSTIC_HOME: home }, logFile: "/l", workingDirectory: "/" };
  return writeService(deps, spec);
}

async function failure(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => new Error("expected a refusal"),
    (cause: unknown) => cause,
  );
}

describe("installService from a source checkout", () => {
  it.each([
    ["a loader flag", ["/usr/bin/node", "--import", "tsx", "/src/main.js"]],
    ["a loader flag with =", ["/usr/bin/node", "--import=tsx", "/src/main.js"]],
    ["a .ts entry", ["/usr/bin/node", "/src/main.ts"]],
  ])("refuses %s before it runs or writes anything", async (_name, entry) => {
    const { deps, calls } = launchctl();
    const error = await failure(installService({ home: paths.home, entry, env: ENV, deps }));
    expect(error).toMatchObject({ code: "service-from-source" });
    expect((error as { hint: string }).hint).toContain("`--dry-run` still works");
    expect(calls).toEqual([]);
    expect(existsSync(serviceFile(userHome, "launchd"))).toBe(false);
  });

  it("still shows a dry run", () => {
    const { deps } = launchctl();
    const entry = ["/usr/bin/node", "--import", "tsx", "/src/main.ts"];
    expect(dryRunService({ home: paths.home, entry, env: ENV, deps }).text).toContain("tsx");
  });
});

describe("a unit installed for another home", () => {
  it("is not replaced by install, and the hint names that home", async () => {
    const { deps, calls } = launchctl();
    const file = await unitFor(deps, "/elsewhere/.agnostic");
    const error = await failure(installService({ home: paths.home, entry: ENTRY, env: ENV, deps }));
    expect(error).toMatchObject({ code: "service-other-home" });
    expect((error as { hint: string }).hint).toContain("/elsewhere/.agnostic");
    expect(await readFile(file, "utf8")).toContain("/elsewhere/.agnostic");
    expect(calls.filter((call) => call[1] !== "print")).toEqual([]);
  });

  it("is not removed by uninstall", async () => {
    const { deps, calls } = launchctl();
    const file = await unitFor(deps, "/elsewhere/.agnostic");
    const error = await failure(uninstallService({ home: paths.home, deps }));
    expect(error).toMatchObject({ code: "service-other-home" });
    expect(existsSync(file)).toBe(true);
    expect(calls.filter((call) => call[1] !== "print")).toEqual([]);
  });
});

describe("installService waiting for the new daemon", () => {
  it("does not take the old daemon's /health for the new one after a slow unload", async () => {
    const old = await fakeAgnd(paths);
    fakes.push(old);
    let fresh: FakeAgnd | undefined;
    // bootout leaves the old daemon answering; the new one comes up a moment after bootstrap.
    const { deps } = launchctl({
      pid: () => fresh?.pid ?? old.pid,
      onBootstrap: () => {
        setTimeout(async () => {
          fresh = await fakeAgnd(paths);
          fakes.push(fresh);
        }, 300);
      },
    });
    await unitFor(deps, paths.home);
    const result: InstallResult = await installService({
      home: paths.home,
      entry: ENTRY,
      env: ENV,
      deps,
    });
    expect(result.info.pid).not.toBe(old.pid);
    expect(result.info.pid).toBe(fresh?.pid);
    expect(result.stoppedPid).toBeNull();
  });

  it("times out with daemon-start-failed and says the service is still installed", async () => {
    const { deps } = launchctl();
    const error = await failure(
      installService({ home: paths.home, entry: ENTRY, env: ENV, deps, waitMs: 150 }),
    );
    expect(error).toMatchObject({ code: "daemon-start-failed" });
    expect((error as { hint: string }).hint).toContain("The service is still installed");
    expect(existsSync(serviceFile(userHome, "launchd"))).toBe(true);
  });
});
