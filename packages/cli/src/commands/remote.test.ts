import type { RemoteResponse } from "@agnostic/core";
import { describe, expect, it } from "vitest";
import { createTestContext } from "../test-context.js";
import { remoteCommand } from "./remote.js";

const READY: RemoteResponse = {
  tailscale: { state: "ready", version: "1.106.4", dnsName: "mac.tail.ts.net", https: true },
  forward: { target: "http://127.0.0.1:7431/mcp", current: true },
  url: "https://mac.tail.ts.net/mcp",
  port: 7431,
};

const OFF: RemoteResponse = {
  tailscale: { state: "missing", version: null, dnsName: null, https: false },
  forward: null,
  url: null,
  port: 7431,
};

describe("agn remote", () => {
  it("prints the tailnet address on enable and status", async () => {
    const cli = createTestContext({
      client: { enableRemote: async () => READY, remote: async () => READY },
    });
    await remoteCommand(cli.ctx).parseAsync(["enable"], { from: "user" });
    expect(cli.out).toEqual([
      "remote: https://mac.tail.ts.net/mcp -> 127.0.0.1:7431/mcp (tailnet only)",
      "Clients need a client token: agn mcp clients add <name>",
    ]);

    cli.out.length = 0;
    await remoteCommand(cli.ctx).parseAsync(["status"], { from: "user" });
    expect(cli.out).toEqual([
      "remote: https://mac.tail.ts.net/mcp -> 127.0.0.1:7431/mcp (tailnet only)",
    ]);
  });

  it("prints off reason when tailscale is missing and confirms removal on disable", async () => {
    const cli = createTestContext({
      client: { remote: async () => OFF, disableRemote: async () => OFF },
    });
    await remoteCommand(cli.ctx).parseAsync(["status"], { from: "user" });
    expect(cli.out).toEqual(["remote: off (tailscale not installed)"]);

    const active = createTestContext({
      client: {
        remote: async () => READY,
        disableRemote: async () => ({ ...READY, forward: null, url: null }),
      },
    });
    await remoteCommand(active.ctx).parseAsync(["disable"], { from: "user" });
    expect(active.out).toEqual(["remote: off; the /mcp forward was removed"]);
  });
});
