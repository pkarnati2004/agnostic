import type { ServiceReport, ToolReport } from "@agnostic/core";
import { describe, expect, it } from "vitest";
import { createTestContext } from "../test-context.js";
import { doctorCommand } from "./doctor.js";
import { doctorResponse, harnessReport } from "./doctor-fixture.js";

const GH: ToolReport = { tool: "gh", path: null, version: null, login: "unknown" };
const INSTALLED: ServiceReport = {
  platform: "launchd",
  installed: true,
  file: "/Users/dev/Library/LaunchAgents/dev.agnostic.agnd.plist",
  loaded: true,
  runsThisDaemon: true,
};

async function doctorLines(service: ServiceReport, json = false): Promise<string[]> {
  const response = doctorResponse({ harnesses: [harnessReport({})], tools: [GH], service });
  const cli = createTestContext({ client: { doctor: () => Promise.resolve(response) } });
  cli.ctx.json = json;
  await doctorCommand(cli.ctx).parseAsync([], { from: "user" });
  return cli.out;
}

function serviceRow(lines: string[]): string | undefined {
  return lines.find((line) => line.startsWith("service:"));
}

describe("agn doctor's service line", () => {
  it("comes right after the tools lines and says how to install", async () => {
    const lines = await doctorLines({ ...INSTALLED, installed: false, loaded: false, file: null });
    const tools = lines.indexOf("tools: gh not installed");
    expect(lines[tools + 1]).toBe(
      "service: not installed (agn daemon install starts agnd at login)",
    );
  });

  it("says whether the loaded service runs the daemon that answered", async () => {
    expect(serviceRow(await doctorLines(INSTALLED))).toBe(
      "service: launchd dev.agnostic.agnd, loaded, running this daemon",
    );
    expect(serviceRow(await doctorLines({ ...INSTALLED, runsThisDaemon: false }))).toBe(
      "service: launchd dev.agnostic.agnd, loaded, not running this daemon",
    );
  });

  it("names the systemd unit, and a unit that is not loaded", async () => {
    const lines = await doctorLines({ ...INSTALLED, platform: "systemd", loaded: false });
    expect(serviceRow(lines)).toBe("service: systemd agnd.service, not loaded");
  });

  it("prints why the manager could not be asked, in parentheses", async () => {
    const reason = "systemctl exited with code 1";
    const lines = await doctorLines({ ...INSTALLED, loaded: false, runsThisDaemon: false, reason });
    expect(serviceRow(lines)).toBe(
      "service: launchd dev.agnostic.agnd, unknown (systemctl exited with code 1)",
    );
  });

  it("carries the report in --json", async () => {
    const lines = await doctorLines(INSTALLED, true);
    expect(JSON.parse(lines.join("\n")).service).toEqual(INSTALLED);
  });
});
