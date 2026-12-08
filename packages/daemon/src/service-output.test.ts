import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ProcessError, type RunResult, type ServiceDeps, serviceFile } from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { serviceLine } from "./service-output.js";

let userHome: string;

beforeEach(async () => {
  userHome = await mkdtemp(join(tmpdir(), "agn-svc-line-"));
});

afterEach(() => rm(userHome, { recursive: true, force: true }));

function deps(print: string | null, platform: NodeJS.Platform = "darwin"): ServiceDeps {
  const run = async (command: string, args: string[] = []): Promise<RunResult> => {
    if (print === null) {
      throw new ProcessError("launchctl print exited with code 113", {
        code: "process-failed",
        command,
        args,
        exitCode: 113,
        stderr: "",
      });
    }
    return { stdout: print, stderr: "", exitCode: 0, durationMs: 1 };
  };
  return { userHome, platform, uid: 501, run };
}

async function installPlist(): Promise<void> {
  const file = serviceFile(userHome, "launchd");
  await mkdir(join(file, ".."), { recursive: true });
  await writeFile(file, "<plist/>");
}

describe("serviceLine", () => {
  it("says not installed when there is no unit, and on a platform without a manager", async () => {
    expect(await serviceLine(deps(""), null)).toBe("service: not installed");
    expect(await serviceLine(deps("", "win32"), null)).toBe("service: not installed");
  });

  it("names the label, the load state and the pid", async () => {
    await installPlist();
    expect(await serviceLine(deps("\tpid = 812\n"), 812)).toBe(
      "service: launchd dev.agnostic.agnd, loaded, pid 812",
    );
    expect(await serviceLine(deps(null), 812)).toBe(
      "service: launchd dev.agnostic.agnd, not loaded, pid -",
    );
  });

  it("marks a service pid that is not the daemon daemon.json names", async () => {
    await installPlist();
    expect(await serviceLine(deps("\tpid = 900\n"), 812)).toBe(
      "service: launchd dev.agnostic.agnd, loaded, pid 900 (not this daemon)",
    );
  });
});
