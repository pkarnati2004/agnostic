import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ProcessError, type RunResult, type ServiceDeps, serviceFile } from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { serviceReport } from "./service-lifecycle.js";

let userHome: string;

beforeEach(async () => {
  userHome = await mkdtemp(join(tmpdir(), "agn-svc-report-"));
});

afterEach(() => rm(userHome, { recursive: true, force: true }));

/** A launchctl whose `print` answers `stdout`, or refuses when it is null. */
function deps(stdout: string | null, platform: NodeJS.Platform = "darwin"): ServiceDeps {
  const run = async (command: string, args: string[] = []): Promise<RunResult> => {
    if (stdout === null) {
      throw new ProcessError("launchctl print exited with code 113", {
        code: "process-failed",
        command,
        args,
        exitCode: 113,
        stderr: "",
      });
    }
    return { stdout, stderr: "", exitCode: 0, durationMs: 1 };
  };
  return { userHome, platform, uid: 501, run };
}

async function installPlist(): Promise<string> {
  const file = serviceFile(userHome, "launchd");
  await mkdir(join(file, ".."), { recursive: true });
  await writeFile(file, "<plist/>");
  return file;
}

describe("serviceReport", () => {
  it("reports an installed, loaded service that runs this daemon", async () => {
    const file = await installPlist();
    expect(await serviceReport(deps("\tpid = 812\n"), 812)).toEqual({
      platform: "launchd",
      installed: true,
      file,
      loaded: true,
      runsThisDaemon: true,
    });
  });

  it("reports an installed service that is loaded but runs another daemon", async () => {
    await installPlist();
    expect(await serviceReport(deps("\tpid = 900\n"), 812)).toMatchObject({
      installed: true,
      loaded: true,
      runsThisDaemon: false,
    });
  });

  it("reports an installed service that is not loaded", async () => {
    const file = await installPlist();
    expect(await serviceReport(deps(null), 812)).toEqual({
      platform: "launchd",
      installed: true,
      file,
      loaded: false,
      runsThisDaemon: false,
    });
  });

  it("reports no service when no unit exists, without asking the manager", async () => {
    const report = await serviceReport(deps(null), 812);
    expect(report).toMatchObject({ installed: false, loaded: false, runsThisDaemon: false });
    expect(report.file).toBe(serviceFile(userHome, "launchd"));
  });

  it("reports a unit it cannot read with the reason, instead of failing doctor", async () => {
    const file = serviceFile(userHome, "launchd");
    await mkdir(file, { recursive: true });
    const report = await serviceReport(deps("\tpid = 812\n"), 812);
    expect(report).toMatchObject({
      platform: "launchd",
      installed: true,
      file,
      loaded: false,
      runsThisDaemon: false,
    });
    expect(report.reason).toContain(`cannot read ${file}`);
  });

  it("reports a systemctl that refuses with the reason", async () => {
    const file = serviceFile(userHome, "systemd");
    await mkdir(join(file, ".."), { recursive: true });
    await writeFile(file, "[Service]\n");
    const report = await serviceReport(deps(null, "linux"), 812);
    expect(report).toMatchObject({ platform: "systemd", installed: true, file, loaded: false });
    expect(report.reason).toContain("exited with code 113");
  });

  it("reports an unsupported platform as no platform and not installed", async () => {
    expect(await serviceReport(deps("", "win32"), 812)).toEqual({
      platform: null,
      installed: false,
      file: null,
      loaded: false,
      runsThisDaemon: false,
    });
  });
});
