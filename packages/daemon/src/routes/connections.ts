import {
  AddConnectionRequestSchema,
  type ConnectionResponse,
  type ConnectionsResponse,
} from "@agnostic/core";
import { Hono } from "hono";
import type { DaemonContext } from "../app.js";
import { addConnection, connectionRow, connectionRows, removeConnection } from "../connections.js";
import { requestInvalid } from "../error.js";
import { requestBody } from "../request-body.js";

/**
 * The machine's MCP servers, kept in `~/.agnostic/mcp.yaml`. Each change reads the file and
 * writes it back whole, so the changes run one at a time: two adds at once would otherwise each
 * write the file without the other's server.
 */
export function connectionRoutes(ctx: DaemonContext): Hono {
  let last: Promise<unknown> = Promise.resolve();
  const serial = <T>(change: () => Promise<T>): Promise<T> => {
    const next = last.then(change, change);
    last = next.catch(() => undefined);
    return next;
  };

  return new Hono()
    .get("/connections", async (c) => {
      const body: ConnectionsResponse = {
        connections: await connectionRows(ctx),
        file: ctx.paths.mcp,
      };
      return c.json(body);
    })
    .post("/connections", async (c) => {
      const parsed = AddConnectionRequestSchema.safeParse(await requestBody(c.req.raw));
      if (!parsed.success) {
        throw requestInvalid(parsed.error);
      }
      const added = await serial(() => addConnection(ctx, parsed.data));
      const body: ConnectionResponse = { connection: await connectionRow(ctx, added) };
      return c.json(body, 201);
    })
    .delete("/connections/:name", async (c) => {
      const removed = await serial(() => removeConnection(ctx, c.req.param("name")));
      const body: ConnectionResponse = { connection: await connectionRow(ctx, removed) };
      return c.json(body);
    });
}
