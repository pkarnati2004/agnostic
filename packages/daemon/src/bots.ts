import type { Dirent } from "node:fs";
import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import {
  type AddBotRequest,
  BOT_TEMPLATE,
  type BotDefinition,
  BotNameSchema,
  type BotRow,
  botFilePath,
  ConfigError,
  type Connection,
  errorCode,
  type Limits,
  LimitsSchema,
  memoryPaths,
  parseBotFile,
  readConnections,
  readTextFile,
  type Task,
  unknownConnections,
} from "@agnostic/core";
import type { DaemonContext } from "./app.js";
import { readDaemonConfig } from "./daemon-config.js";
import { DaemonError } from "./error.js";

const OPEN: Task["status"][] = ["queued", "running", "waiting"];

/** The memory folder's root; every bot route needs one, so its absence is one refusal. */
async function memoryRoot(ctx: DaemonContext): Promise<string> {
  const root = (await readDaemonConfig(ctx.paths)).memory.path;
  if (root === null) {
    throw new DaemonError("no memory folder is set, so there are no bots to read", {
      code: "memory-not-set",
      hint: "Run `agn memory init [path]` to make or adopt one.",
    });
  }
  return root;
}

/** `<memory>/bots/`, where `GET /bots` says the files are. */
export async function botsFolder(ctx: DaemonContext): Promise<string> {
  return memoryPaths(await memoryRoot(ctx)).bots;
}

/**
 * A bot is its file, read on every use (like a task note), so an edit counts on the next run.
 * A file that does not parse is `bot-file-invalid`, naming the file and the key.
 */
export async function readBot(ctx: DaemonContext, name: string): Promise<BotDefinition> {
  const file = botFilePath(await memoryRoot(ctx), name);
  const text = await readBotText(file);
  if (text === null) {
    throw new DaemonError(`no bot named ${name}: ${file} does not exist`, {
      code: "bot-not-found",
      hint: `Run \`agn bot add ${name}\` to write one.`,
    });
  }
  return parseBotFile(text, file, name);
}

/** Every `bots/*.md`; a file that does not parse is a row with `problem` set, never left out. */
export async function botRows(ctx: DaemonContext): Promise<BotRow[]> {
  const folder = await botsFolder(ctx);
  const names = await botFileNames(folder);
  const connections = await readConnections(ctx.paths.mcp);
  const rows: BotRow[] = [];
  for (const name of names) {
    const file = join(folder, `${name}.md`);
    rows.push(await rowFor(ctx, connections, file, name));
  }
  return rows;
}

/** One bot as `GET /bots/:name` answers it: a file that does not parse is refused, not a row. */
export async function botRow(ctx: DaemonContext, bot: BotDefinition): Promise<BotRow> {
  return goodRow(ctx, bot, await readConnections(ctx.paths.mcp));
}

/** Parses before writing, so a refused text leaves nothing behind; an existing file stays. */
export async function writeBot(ctx: DaemonContext, req: AddBotRequest): Promise<BotDefinition> {
  const file = botFilePath(await memoryRoot(ctx), req.name);
  const text = req.text ?? BOT_TEMPLATE;
  const bot = parseBotFile(text, file, req.name);
  await mkdir(dirname(file), { recursive: true });
  try {
    // `wx` refuses a file that is already there in the same call that creates it.
    await writeFile(file, text, { encoding: "utf8", flag: "wx" });
  } catch (cause) {
    if (errorCode(cause) === "EEXIST") {
      throw new DaemonError(`a bot named ${req.name} already exists: ${file}`, {
        code: "bot-exists",
        hint: `Edit ${file}, or run \`agn bot remove ${req.name}\` first.`,
      });
    }
    throw cause;
  }
  return bot;
}

/** Reads first, so the answer is the bot that was removed; a file that does not parse goes too. */
export async function removeBot(ctx: DaemonContext, name: string): Promise<BotRow> {
  const file = botFilePath(await memoryRoot(ctx), name);
  const text = await readBotText(file);
  if (text === null) {
    throw new DaemonError(`no bot named ${name}: ${file} does not exist`, {
      code: "bot-not-found",
      hint: "Run `agn bot list` to see the bots there are.",
    });
  }
  const row = await rowFor(ctx, await readConnections(ctx.paths.mcp), file, name, text);
  // `force`: a file gone between the read and here is still removed, which is what was asked.
  await rm(file, { force: true });
  return row;
}

/** A `<name>.md` that is a folder is a bad bot file, not a daemon fault. */
async function readBotText(file: string): Promise<string | null> {
  try {
    return await readTextFile(file);
  } catch (cause) {
    if (errorCode(cause) === "EISDIR") {
      throw new DaemonError(`${file} is a folder, not a bot file`, {
        code: "bot-file-invalid",
        hint: `Move ${file} out of the bots folder.`,
      });
    }
    throw cause;
  }
}

async function rowFor(
  ctx: DaemonContext,
  connections: Connection[],
  file: string,
  name: string,
  text?: string,
): Promise<BotRow> {
  if (!BotNameSchema.safeParse(name).success) {
    return badRow(file, name, `${file}: ${name} is not a bot name; rename the file`);
  }
  try {
    const bot = parseBotFile(text ?? (await readTextFile(file)) ?? "", file, name);
    return goodRow(ctx, bot, connections);
  } catch (cause) {
    if (cause instanceof ConfigError) {
      return badRow(file, name, cause.message);
    }
    throw cause;
  }
}

function goodRow(ctx: DaemonContext, bot: BotDefinition, connections: Connection[]): BotRow {
  return {
    ...bot,
    problem: null,
    unknownConnections: unknownConnections(bot, connections),
    openRuns: ctx.ledger.tasks.list({ bot: bot.name, status: OPEN }).length,
  };
}

// A file agn cannot read has no settings to show; the row keeps the defaults and says why.
const NO_LIMITS: Limits = LimitsSchema.parse({});

function badRow(file: string, name: string, problem: string): BotRow {
  return {
    name,
    file,
    profile: "",
    connections: [],
    limits: NO_LIMITS,
    instructions: "",
    problem,
    unknownConnections: [],
    openRuns: 0,
  };
}

/** The basenames of the folder's `.md` files, sorted; no folder yet is no bots. */
async function botFileNames(folder: string): Promise<string[]> {
  try {
    const entries = await readdir(folder, { withFileTypes: true });
    const names: string[] = [];
    for (const entry of entries) {
      if (entry.name.endsWith(".md") && (await isFileOrLinkToOne(folder, entry))) {
        names.push(basename(entry.name, ".md"));
      }
    }
    return names.sort();
  } catch (cause) {
    if (errorCode(cause) === "ENOENT") {
      return [];
    }
    throw cause;
  }
}

/** A symlinked bot file is listed, since `readBot` follows the link to run it. */
async function isFileOrLinkToOne(folder: string, entry: Dirent): Promise<boolean> {
  if (entry.isFile()) {
    return true;
  }
  if (!entry.isSymbolicLink()) {
    return false;
  }
  // A dangling link has nothing to list.
  const target = await stat(join(folder, entry.name)).catch((cause: unknown) => {
    if (errorCode(cause) === "ENOENT") {
      return null;
    }
    throw cause;
  });
  return target?.isFile() === true;
}
