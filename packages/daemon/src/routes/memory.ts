import { resolve } from "node:path";
import {
  defaultMemoryPath,
  initMemoryFolder,
  MemoryFileQuerySchema,
  MemoryInitRequestSchema,
  type MemoryInitResponse,
  MoveMemoryFileRequestSchema,
  WriteMemoryFileRequestSchema,
} from "@agnostic/core";
import { Hono } from "hono";
import type { DaemonContext } from "../app.js";
import { readDaemonConfig } from "../daemon-config.js";
import { writeDaemonConfig } from "../daemon-config-write.js";
import { requestInvalid } from "../error.js";
import { listMemoryFiles, readMemoryFile } from "../memory-files.js";
import { moveMemoryFile, writeMemoryFile } from "../memory-write.js";
import { requestBody } from "../request-body.js";

/**
 * The daemon makes the folder and records it, as `POST /repos/:id/init` writes `.ag/`, so the CLI
 * and the workspace ask for the same thing in the same words. The folder is written before the
 * config, so a refused path leaves config.yaml as it was. The two reads write nothing: the
 * folder's files are the user's. The file route takes the path as a query parameter, so a nested
 * path needs no wildcard route.
 */
export function memoryRoutes(ctx: DaemonContext): Hono {
  return new Hono()
    .post("/memory/init", async (c) => {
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
    })
    .get("/memory/files", async (c) => c.json(await listMemoryFiles(ctx)))
    .get("/memory/file", async (c) => {
      const parsed = MemoryFileQuerySchema.safeParse(c.req.query());
      if (!parsed.success) {
        throw requestInvalid(parsed.error);
      }
      return c.json(await readMemoryFile(ctx, parsed.data.path));
    })
    .put("/memory/file", async (c) => {
      const parsed = WriteMemoryFileRequestSchema.safeParse(await requestBody(c.req.raw));
      if (!parsed.success) {
        throw requestInvalid(parsed.error);
      }
      return c.json(await writeMemoryFile(ctx, parsed.data));
    })
    .post("/memory/move", async (c) => {
      const parsed = MoveMemoryFileRequestSchema.safeParse(await requestBody(c.req.raw));
      if (!parsed.success) {
        throw requestInvalid(parsed.error);
      }
      return c.json(await moveMemoryFile(ctx, parsed.data));
    });
}
