import { Hono } from "hono";
import type { DaemonContext } from "../app.js";
import {
  addMcpForward,
  assertEnablePreconditions,
  readMcpForward,
  readRemoteResponse,
  removeMcpForward,
  tailscaleState,
} from "../tailscale.js";

/**
 * Main-token-only routes for configuring Tailscale Serve in front of `/mcp`. The daemon itself
 * stays bound to 127.0.0.1; Tailscale proxies `/mcp` alone over the user's tailnet.
 */
export function remoteRoutes(ctx: DaemonContext): Hono {
  return new Hono()
    .get("/remote", async (c) =>
      c.json(await readRemoteResponse(ctx.port(), ctx.env, ctx.runProcess)),
    )
    .post("/remote/enable", async (c) => {
      const ts = await tailscaleState(ctx.env, ctx.runProcess);
      assertEnablePreconditions(ts);
      await addMcpForward(ctx.port(), ctx.env, ctx.runProcess);
      return c.json(await readRemoteResponse(ctx.port(), ctx.env, ctx.runProcess));
    })
    .post("/remote/disable", async (c) => {
      const ts = await tailscaleState(ctx.env, ctx.runProcess);
      if (ts.state === "ready") {
        const current = await readMcpForward(ctx.env, ctx.runProcess);
        if (current !== null) {
          await removeMcpForward(ctx.env, ctx.runProcess);
        }
      }
      return c.json(await readRemoteResponse(ctx.port(), ctx.env, ctx.runProcess));
    });
}
