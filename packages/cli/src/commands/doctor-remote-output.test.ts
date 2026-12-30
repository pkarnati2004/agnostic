import type { DoctorResponse } from "@agnostic/core";
import { describe, expect, it } from "vitest";
import { runMain } from "../program.js";
import { createTestContext } from "../test-context.js";
import { doctorResponse, harnessReport } from "./doctor-fixture.js";

const argv = (...args: string[]) => [process.execPath, "agn", "doctor", ...args];
const client = (response: DoctorResponse) => ({ doctor: () => Promise.resolve(response) });

const warnsOnly = doctorResponse({
  harnesses: [harnessReport({ login: "unknown" })],
  service: {
    platform: "launchd",
    installed: true,
    file: "/p",
    loaded: true,
    runsThisDaemon: false,
  },
  remote: { tailscale: "ready", enabled: true, url: "https://mac.tail.ts.net/mcp" },
  memory: { path: "/m", present: true },
});

describe("agn doctor --remote output", () => {
  it("exits 0 when only warns remain", async () => {
    const cli = createTestContext({ client: client(warnsOnly) });
    expect(await runMain(argv("--remote"), cli.ctx)).toBe(0);
    expect(cli.out.at(-1)).toBe("ready: yes");
  });

  it("--json has exactly ready and checks, each check with name, state, text, hint", async () => {
    const cli = createTestContext({ client: client(warnsOnly) });
    expect(await runMain(argv("--remote", "--json"), cli.ctx)).toBe(0);
    const body = JSON.parse(cli.out.join("\n"));
    expect(Object.keys(body)).toEqual(["ready", "checks"]);
    expect(body.ready).toBe(true);
    for (const check of body.checks) {
      expect(Object.keys(check)).toEqual(["name", "state", "text", "hint"]);
    }
  });

  it("plain agn doctor prints no host or memory line", async () => {
    const cli = createTestContext({ client: client(warnsOnly) });
    await runMain(argv(), cli.ctx);
    const text = cli.out.join("\n");
    expect(text).not.toMatch(/^(host|memory|awake)\b/m);
    expect(text).not.toContain("pmset sleep 0");
  });
});
