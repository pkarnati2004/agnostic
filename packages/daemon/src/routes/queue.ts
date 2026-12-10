import type { QueueResponse, RunResultResponse, TaskResponse } from "@agnostic/core";
import { Hono } from "hono";
import type { DaemonContext } from "../app.js";
import { queueRows } from "../queue.js";
import { resolveTaskId } from "../resolve-id.js";
import { markRead, runResult } from "../task-read.js";

/** What needs the user, a run's result as written, and the mark that takes a result off the list. */
export function queueRoutes(ctx: DaemonContext): Hono {
  return new Hono()
    .get("/queue", async (c) => {
      const body: QueueResponse = await queueRows(ctx);
      return c.json(body);
    })
    .get("/tasks/:id/result", async (c) => {
      const task = await ctx.lifecycle.reconcile(resolveTaskId(ctx.ledger, c.req.param("id")));
      const body: RunResultResponse = await runResult(ctx, task);
      return c.json(body);
    })
    .post("/tasks/:id/read", async (c) => {
      const task = await ctx.lifecycle.reconcile(resolveTaskId(ctx.ledger, c.req.param("id")));
      const body: TaskResponse = { task: markRead(ctx, task) };
      return c.json(body);
    });
}
