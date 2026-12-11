import type { DoctorResponse } from "@agnostic/core";
import { describe, expect, it } from "vitest";
import { runMain } from "../program.js";
import { createTestContext } from "../test-context.js";
import { doctorResponse, harnessReport } from "./doctor-fixture.js";

function argv(...args: string[]): string[] {
  return [process.execPath, "agn", "doctor", ...args];
}

/** Nothing set up: no service, no signed-in agent, no memory folder. */
const notReady = doctorResponse({ harnesses: [harnessReport({ login: "logged-out" })] });
const ready = doctorResponse({
  harnesses: [harnessReport({})],
  service: {
    platform: "launchd",
    installed: true,
    file: "/Users/dev/Library/LaunchAgents/dev.agnostic.agnd.plist",
    loaded: true,
    runsThisDaemon: true,
  },
  memory: { path: "/Users/dev/agnostic-memory", present: true },
});

function daemon(response: DoctorResponse) {
  const requests: unknown[] = [];
  return {
    requests,
    client: {
      doctor: (request?: unknown) => {
        requests.push(request);
        return Promise.resolve(response);
      },
    },
  };
}

describe("agn doctor --remote", () => {
  it("prints the checklist alone and exits 1 when something fails", async () => {
    const cli = createTestContext({ client: daemon(notReady).client });
    expect(await runMain(argv("--remote"), cli.ctx)).toBe(1);
    expect(cli.out[0]).toBe("fail  service: not installed");
    expect(cli.out.at(-1)).toBe("ready: no (3 to fix)");
    expect(cli.out.some((line) => line.startsWith("harness"))).toBe(false);
  });

  it("exits 0 and prints ready: yes when nothing fails", async () => {
    const cli = createTestContext({ client: daemon(ready).client });
    expect(await runMain(argv("--remote"), cli.ctx)).toBe(0);
    expect(cli.out.at(-1)).toBe("ready: yes");
    expect(cli.out).toContain("ok    agents: claude-code signed in and can run unattended");
  });

  it("prints { ready, checks } under --json and nothing else", async () => {
    const cli = createTestContext({ client: daemon(notReady).client });
    expect(await runMain(argv("--remote", "--json"), cli.ctx)).toBe(1);
    const body = JSON.parse(cli.out.join("\n"));
    expect(Object.keys(body)).toEqual(["ready", "checks"]);
    expect(body.ready).toBe(false);
    expect(body.checks).toHaveLength(5);
  });

  it("asks no plan question on a terminal, even with a plan unknown", async () => {
    const unknownPlan = doctorResponse({
      harnesses: [harnessReport({ plan: null, models: [], modelSource: "none" })],
    });
    const { requests, client } = daemon(unknownPlan);
    const cli = createTestContext({ client, stdin: ["2"] });
    await runMain(argv("--remote"), cli.ctx);
    expect(requests).toEqual([undefined]);
    expect(cli.out.some((line) => line.includes("1) Pro"))).toBe(false);
  });

  it("refuses --plan with --remote as a usage error", async () => {
    const { requests, client } = daemon(ready);
    const cli = createTestContext({ client });
    expect(await runMain(argv("--remote", "--plan", "claude=max20"), cli.ctx)).toBe(2);
    expect(requests).toEqual([]);
    expect(cli.err.join("\n")).toContain("--remote");
  });
});
