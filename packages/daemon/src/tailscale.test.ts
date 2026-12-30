import { ProcessError, type run } from "@agnostic/core";
import { describe, expect, it } from "vitest";
import {
  addMcpForward,
  expectedTarget,
  readMcpForward,
  removeMcpForward,
  tailscaleState,
} from "./tailscale.js";

type Call = { cmd: string; args: string[] };

const READY_STATUS = JSON.stringify({
  BackendState: "Running",
  CertDomains: ["mac.tail1234.ts.net"],
  Self: { DNSName: "mac.tail1234.ts.net." },
});

const SERVE_STATUS = JSON.stringify({
  Web: {
    "mac.tail1234.ts.net:443": {
      Handlers: {
        "/": { Proxy: "http://127.0.0.1:8080" },
        "/mcp": { Proxy: "http://127.0.0.1:7431/mcp" },
      },
    },
  },
});

function fakeRun(handler: (args: string[]) => string | ProcessError): {
  runFn: typeof run;
  calls: Call[];
} {
  const calls: Call[] = [];
  const runFn = (async (cmd, args = []) => {
    const argv = [...args];
    calls.push({ cmd, args: argv });
    const out = handler(argv);
    if (out instanceof ProcessError) {
      throw out;
    }
    return { stdout: out, stderr: "", exitCode: 0, durationMs: 0 };
  }) as typeof run;
  return { runFn, calls };
}

describe("tailscale adapter", () => {
  it("reads ready state, signed-out state, and missing binary", async () => {
    const ready = fakeRun((args) => (args[0] === "version" ? "1.106.4\n" : READY_STATUS));
    expect(await tailscaleState({}, ready.runFn)).toEqual({
      state: "ready",
      dnsName: "mac.tail1234.ts.net",
      https: true,
      version: "1.106.4",
    });

    const signedOut = fakeRun((args) =>
      args[0] === "version" ? "1.106.4\n" : JSON.stringify({ BackendState: "NeedsLogin" }),
    );
    expect(await tailscaleState({}, signedOut.runFn)).toEqual({
      state: "signed-out",
      backendState: "NeedsLogin",
      version: "1.106.4",
    });

    const missing = fakeRun(
      () =>
        new ProcessError("missing", {
          code: "process-not-found",
          command: "tailscale",
          args: [],
          exitCode: null,
          stderr: "",
        }),
    );
    expect(await tailscaleState({}, missing.runFn)).toEqual({ state: "missing" });
  });

  it("reads /mcp beside other handlers, adds/removes /mcp only, and never runs reset", async () => {
    const { runFn, calls } = fakeRun((args) => (args[1] === "status" ? SERVE_STATUS : ""));
    expect(await readMcpForward({}, runFn)).toEqual({ target: expectedTarget(7431) });

    await addMcpForward(7431, {}, runFn);
    await removeMcpForward({}, runFn);

    expect(calls[1]?.args).toEqual([
      "serve",
      "--bg",
      "--yes",
      "--https=443",
      "--set-path",
      "/mcp",
      "http://127.0.0.1:7431/mcp",
    ]);
    expect(calls[2]?.args).toEqual(["serve", "--https=443", "--set-path", "/mcp", "off"]);
    for (const call of calls) {
      expect(call.args).not.toContain("reset");
    }
  });
});
