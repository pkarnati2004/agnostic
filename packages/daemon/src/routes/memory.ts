import { resolve } from "node:path";
import {
  defaultMemoryPath,
  initMemoryFolder,
  MemoryInitRequestSchema,
  type MemoryInitResponse,
} from "@agnostic/core";
import { Hono } from "hono";
import type { DaemonContext } from "../app.js";
import { readDaemonConfig } from "../daemon-config.js";
import { writeDaemonConfig } from "../daemon-config-write.js";
import { requestInvalid } from "../error.js";
import { requestBody } from "../request-body.js";

/**
 * The daemon makes the folder and records it, as `POST /repos/:id/init` writes `.ag/`, so the CLI
 * and the workspace ask for the same thing in the same words. The folder is written before the
 * config, so a refused path leaves config.yaml as it was.
 */
export function memoryRoutes(ctx: DaemonContext): Hono {
  return new Hono().post("/memory/init", async (c) => {
    const parsed = MemoryInitRequestSchema.safeParse(await requestBody(c.req.raw));
    if (!parsed.success) {
      throw requestInvalid(parsed.error);
    }
    const root = resolve(parsed.data.path ?? defaultMemoryPath(ctx.home));
    const previous = (await readDaemonConfig(ctx.paths)).memory.path;
    const result = await initMemoryFolder(root);
    await writeDaemonConfig(ctx.paths, { memory: { path: root } });
    const body: MemoryInitResponse = { ...result, previous };
    return c.json(body, 201);
  });
}
