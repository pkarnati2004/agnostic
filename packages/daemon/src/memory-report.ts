import { stat } from "node:fs/promises";
import type { MemoryReport } from "@agnostic/core";
import type { DaemonContext } from "./app.js";
import { readDaemonConfig } from "./daemon-config.js";

/**
 * One stat of the root config.yaml names. A file, a missing folder and one the daemon cannot
 * reach all answer not present: doctor reports the folder, it does not fail over it.
 */
export async function memoryReport(ctx: Pick<DaemonContext, "paths">): Promise<MemoryReport> {
  const { path } = (await readDaemonConfig(ctx.paths)).memory;
  if (path === null) {
    return { path, present: false };
  }
  // Any stat failure (missing, a file on the way, no permission on a parent) is not present.
  const found = await stat(path).catch(() => null);
  return { path, present: found?.isDirectory() === true };
}
