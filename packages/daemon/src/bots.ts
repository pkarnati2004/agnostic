import { type BotDefinition, botFilePath, parseBotFile, readTextFile } from "@agnostic/core";
import type { DaemonContext } from "./app.js";
import { readDaemonConfig } from "./daemon-config.js";
import { DaemonError } from "./error.js";

/**
 * A bot is its file, read on every use (like a task note), so an edit counts on the next run.
 * A file that does not parse is `bot-file-invalid`, naming the file and the key.
 */
export async function readBot(ctx: DaemonContext, name: string): Promise<BotDefinition> {
  const root = (await readDaemonConfig(ctx.paths)).memory.path;
  if (root === null) {
    throw new DaemonError("no memory folder is set, so there are no bots to read", {
      code: "memory-not-set",
      hint: "Run `agn memory init [path]` to make or adopt one.",
    });
  }
  const file = botFilePath(root, name);
  const text = await readTextFile(file);
  if (text === null) {
    throw new DaemonError(`no bot named ${name}: ${file} does not exist`, {
      code: "bot-not-found",
      hint: `Run \`agn bot add ${name}\` to write one.`,
    });
  }
  return parseBotFile(text, file, name);
}
