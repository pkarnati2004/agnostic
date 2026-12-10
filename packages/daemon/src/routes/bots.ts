import { BotNameSchema, RunBotRequestSchema } from "@agnostic/core";
import { Hono } from "hono";
import type { DaemonContext } from "../app.js";
import { startBotRun } from "../bot-start.js";
import { requestInvalid } from "../error.js";
import { requestBody } from "../request-body.js";

/** One run of `<memory>/bots/<name>.md`; 201 once the run's process has started. */
export function botRoutes(ctx: DaemonContext): Hono {
  return new Hono().post("/bots/:name/run", async (c) => {
    const name = BotNameSchema.safeParse(c.req.param("name"));
    if (!name.success) {
      throw requestInvalid(name.error);
    }
    const parsed = RunBotRequestSchema.safeParse(await requestBody(c.req.raw));
    if (!parsed.success) {
      throw requestInvalid(parsed.error);
    }
    return c.json(await startBotRun(ctx, name.data, parsed.data), 201);
  });
}
