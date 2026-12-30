import { type ApiErrorBody, ProcessError, type RemoteResponse, type run } from "@agnostic/core";
import { afterEach, describe, expect, it } from "vitest";
import { createTestDaemon, type TestDaemon } from "../test-daemon.js";

let daemon: TestDaemon | null = null;

afterEach(async () => {
  await daemon?.close();
  daemon = null;
});

function missingRun(): typeof run {
  return (async () => {
    throw new ProcessError("not found", {
      code: "process-not-found",
      command: "tailscale",
      args: [],
      exitCode: null,
      stderr: "",
    });
  }) as typeof run;
}

describe("/remote routes", () => {
  it("reports missing tailscale and refuses enable with 409 remote-tailscale-missing", async () => {
    daemon = await createTestDaemon({ runProcess: missingRun() });
    const status = await daemon.request("/remote");
    expect(status.status).toBe(200);
    expect(((await status.json()) as RemoteResponse).tailscale.state).toBe("missing");

    const enable = await daemon.request("/remote/enable", { method: "POST" });
    expect(enable.status).toBe(409);
    expect(((await enable.json()) as ApiErrorBody).error.code).toBe("remote-tailscale-missing");

    const disable = await daemon.request("/remote/disable", { method: "POST" });
    expect(disable.status).toBe(200);
  });

  it("refuses client tokens on /remote with 401", async () => {
    daemon = await createTestDaemon({ runProcess: missingRun() });
    const created = await daemon.request("/clients", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "botclient" }),
    });
    const { token } = (await created.json()) as { token: string };
    const res = await daemon.app.request("/remote/enable", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(401);
  });
});
