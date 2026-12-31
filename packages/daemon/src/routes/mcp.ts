import {
  errorFrame,
  handleRequest,
  type McpServer,
  PROTOCOL_VERSION,
  parseIncoming,
} from "@agnostic/mcp";
import { Hono } from "hono";
import type { DaemonContext } from "../app.js";
import { type ClientEnv, clientAuth } from "../client-auth.js";
import { clientToolRefusal, clientTools } from "../client-limits.js";
import { DaemonError } from "../error.js";
import { clientBackend } from "../mcp-backend.js";

/**
 * Streamable HTTP endpoint for remote MCP clients (`POST /mcp`). Stateless (no Mcp-Session-Id),
 * single JSON-RPC 2.0 message per POST, authenticated exclusively by client bearer tokens.
 */
export function mcpRoutes(ctx: DaemonContext): Hono<ClientEnv> {
  const routes = new Hono<ClientEnv>();
  routes.use("/mcp", clientAuth(ctx.ledger));

  routes.get("/mcp", (c) =>
    c.json({ error: { code: "method-not-allowed", message: "POST /mcp only" } }, 405, {
      Allow: "POST",
    }),
  );
  routes.delete("/mcp", (c) =>
    c.json({ error: { code: "method-not-allowed", message: "POST /mcp only" } }, 405, {
      Allow: "POST",
    }),
  );

  routes.post("/mcp", async (c) => {
    const versionHeader = c.req.header("mcp-protocol-version");
    if (versionHeader !== undefined && versionHeader !== PROTOCOL_VERSION) {
      throw new DaemonError(
        `unsupported MCP-Protocol-Version "${versionHeader}" (expected ${PROTOCOL_VERSION})`,
        {
          code: "request-invalid",
          hint: `Send MCP-Protocol-Version: ${PROTOCOL_VERSION} or omit it.`,
        },
      );
    }
    const raw = await c.req.text();
    const incoming = parseIncoming(raw);
    if (incoming.kind === "invalid") {
      return c.body(errorFrame(incoming.id, incoming.code, incoming.message), 400, {
        "content-type": "application/json",
      });
    }
    if (incoming.kind !== "request") {
      return c.body(null, 202);
    }
    const client = c.get("client");
    const server: McpServer = {
      version: ctx.version,
      tools: clientTools(client.limits),
      refuse: (name) => clientToolRefusal(client, name),
      reportInternal(tool, cause) {
        ctx.log.error("mcp tool internal error", {
          client: client.name,
          tool,
          message: cause instanceof Error ? cause.message : String(cause),
        });
      },
      ...(ctx.mcpPollMs === undefined ? {} : { pollMs: ctx.mcpPollMs }),
    };
    const reply = await handleRequest(server, clientBackend(ctx, client), incoming.request);
    return c.body(reply, 200, { "content-type": "application/json" });
  });

  return routes;
}
