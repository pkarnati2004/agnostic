import { realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  type BotDefinition,
  type BotEditRequest,
  errorCode,
  formatBotFile,
  LimitsSchema,
  parseBotFile,
} from "@agnostic/core";
import type { DaemonContext } from "./app.js";
import { botsFolder } from "./bots.js";
import { DaemonError } from "./error.js";
import { replaceFile } from "./replace-file.js";

/**
 * The file from the form's fields, every key written in the template's order with its default
 * filled, so the file shows what the bot runs with. YAML comments are not kept: there are none to
 * carry from fields.
 */
export function composeBotFile(req: BotEditRequest): string {
  const limits = LimitsSchema.parse(req.limits ?? {});
  const front = {
    profile: req.profile ?? "recommended",
    connections: req.connections ?? [],
    ...limits,
  };
  return formatBotFile(front, req.instructions);
}

/**
 * Rewrites an existing bot file. The text is parsed before anything is written, and the new file
 * is renamed over the old one, so a refusal or a crash leaves the old file as it was.
 */
export async function editBot(
  ctx: DaemonContext,
  name: string,
  req: BotEditRequest,
): Promise<BotDefinition> {
  const file = join(await botsFolder(ctx), `${name}.md`);
  const target = await existingBotFile(file, name);
  const text = composeBotFile(req);
  const bot = parseBotFile(text, file, name);
  try {
    await replaceFile(target, text);
  } catch (cause) {
    // The file went away between the check and the write.
    if (errorCode(cause) === "ENOENT") {
      throw botNotFound(name, file);
    }
    throw cause;
  }
  return bot;
}

/** Where the bytes live: a symlinked bot file is written through, so the link stays a link. */
async function existingBotFile(file: string, name: string): Promise<string> {
  let target: string;
  try {
    target = await realpath(file);
  } catch (cause) {
    if (errorCode(cause) === "ENOENT") {
      throw botNotFound(name, file);
    }
    throw cause;
  }
  if (!(await stat(target)).isFile()) {
    throw new DaemonError(`${file} is a folder, not a bot file`, {
      code: "bot-file-invalid",
      hint: `Move ${file} out of the bots folder.`,
    });
  }
  return target;
}

function botNotFound(name: string, file: string): DaemonError {
  return new DaemonError(`no bot named ${name}: ${file} does not exist`, {
    code: "bot-not-found",
    hint: `Run \`agn bot add ${name}\` to write one.`,
  });
}
