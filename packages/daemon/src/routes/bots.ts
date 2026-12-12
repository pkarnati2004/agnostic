import {
  AddBotRequestSchema,
  BotEditRequestSchema,
  BotNameSchema,
  type BotResponse,
  type BotsResponse,
  RunBotRequestSchema,
} from "@agnostic/core";
import { Hono } from "hono";
import type { DaemonContext } from "../app.js";
import { composeBotFile, editBot } from "../bot-edit.js";
import { startBotRun } from "../bot-start.js";
import { botRow, botRows, botsFolder, readBot, removeBot, writeBot } from "../bots.js";
import { requestInvalid } from "../error.js";
import { requestBody } from "../request-body.js";

/**
 * The daemon is the only writer of `<memory>/bots/` (pick 2), so the CLI and the workspace add,
 * edit and remove a bot the same way. A run is 201 once the run's process has started.
 */
export function botRoutes(ctx: DaemonContext): Hono {
  return new Hono()
    .get("/bots", async (c) => {
      const body: BotsResponse = { bots: await botRows(ctx), folder: await botsFolder(ctx) };
      return c.json(body);
    })
    .post("/bots", async (c) => {
      const parsed = AddBotRequestSchema.safeParse(await requestBody(c.req.raw));
      if (!parsed.success) {
        throw requestInvalid(parsed.error);
      }
      const { name, edit } = parsed.data;
      const text = edit === undefined ? parsed.data.text : composeBotFile(edit);
      const written = await writeBot(ctx, { name, ...(text === undefined ? {} : { text }) });
      const body: BotResponse = { bot: await botRow(ctx, written) };
      return c.json(body, 201);
    })
    .get("/bots/:name", async (c) => {
      const body: BotResponse = {
        bot: await botRow(ctx, await readBot(ctx, botName(c.req.param("name")))),
      };
      return c.json(body);
    })
    .put("/bots/:name", async (c) => {
      const name = botName(c.req.param("name"));
      const parsed = BotEditRequestSchema.safeParse(await requestBody(c.req.raw));
      if (!parsed.success) {
        throw requestInvalid(parsed.error);
      }
      const body: BotResponse = { bot: await botRow(ctx, await editBot(ctx, name, parsed.data)) };
      return c.json(body);
    })
    .delete("/bots/:name", async (c) => {
      const body: BotResponse = { bot: await removeBot(ctx, botName(c.req.param("name"))) };
      return c.json(body);
    })
    .post("/bots/:name/run", async (c) => {
      const name = botName(c.req.param("name"));
      const parsed = RunBotRequestSchema.safeParse(await requestBody(c.req.raw));
      if (!parsed.success) {
        throw requestInvalid(parsed.error);
      }
      return c.json(await startBotRun(ctx, name, parsed.data, { exclusive: false }), 201);
    });
}

function botName(param: string): string {
  const name = BotNameSchema.safeParse(param);
  if (!name.success) {
    throw requestInvalid(name.error);
  }
  return name.data;
}
