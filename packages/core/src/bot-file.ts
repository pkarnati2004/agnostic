import { join } from "node:path";
import { stringify } from "yaml";
import { z } from "zod";
import type { Connection } from "./connection.js";
import { ConfigError } from "./error.js";
import { type FrontMatterFault, parseFrontMatter } from "./front-matter.js";
import { type Limits, LimitsSchema } from "./limits.js";
import { ServerNameSchema } from "./mcp-config.js";
import { memoryPaths } from "./memory-paths.js";

const FENCE = "---";

/** The file is `<name>.md`, so the name follows the connection-name rule and stays one path segment. */
export const BotNameSchema = ServerNameSchema;

/** A profile id, a harness id, or the special value `recommended`; the daemon resolves it at run time. */
export const BotProfileSchema = z.string().min(1);

export const BotFrontMatterSchema = LimitsSchema.extend({
  profile: BotProfileSchema.default("recommended"),
  connections: z.array(ServerNameSchema).default([]),
});
// An empty front matter is a bot that keeps every default.
const BotFileFrontMatterSchema = z.preprocess((value) => value ?? {}, BotFrontMatterSchema);

const ALLOWED_KEYS = ["profile", "connections", ...Object.keys(LimitsSchema.shape)].join(", ");

const HINTS: Record<FrontMatterFault, string> = {
  "no-opening-fence": `Start the file with a ${FENCE} line and put the settings below it.`,
  "no-closing-fence": `Close the settings with a second ${FENCE} line.`,
  invalid: `Allowed keys: ${ALLOWED_KEYS}.`,
};

export type BotDefinition = {
  name: string;
  file: string;
  profile: string;
  connections: string[];
  limits: Limits;
  instructions: string;
};

export const BOT_TEMPLATE = `${FENCE}
profile: recommended           # a profile id, a harness id, or recommended
connections: []                # names from agn connect list
repos: all                     # or a list of repo ids from agn repos
maxRunning: 2
permissionMode: default        # default | edits | full; the most agn will launch with
allowIgnoreBudget: false
allowSkipTests: false
allowPush: false
allowPr: false
${FENCE}
Write what this bot does, as you would tell an agent.
agn sends this text with every run of the bot.
`;

export function botFilePath(memoryRoot: string, name: string): string {
  return join(memoryPaths(memoryRoot).bots, `${name}.md`);
}

/** Settings in the front matter, instructions in the body; an empty body is invalid. */
export function parseBotFile(text: string, file: string, name: string): BotDefinition {
  const source = {
    file,
    code: "bot-file-invalid",
    subject: "the file",
    hint: (fault: FrontMatterFault) => HINTS[fault],
  };
  const { front, body } = parseFrontMatter(text, BotFileFrontMatterSchema, source);
  const instructions = trimBlankLines(body);
  if (instructions === "") {
    throw new ConfigError(`${file}: the body is empty; the bot has no instructions`, {
      code: "bot-file-invalid",
      hint: `Write the instructions below the closing ${FENCE}.`,
      file,
    });
  }
  const { profile, connections, ...limits } = front;
  return { name, file, profile, connections, limits, instructions };
}

export function formatBotFile(
  front: Partial<z.input<typeof BotFrontMatterSchema>>,
  instructions: string,
): string {
  const yaml = Object.keys(front).length === 0 ? "" : stringify(front);
  return `${FENCE}\n${yaml}${FENCE}\n${instructions}\n`;
}

/** The names a bot asks for that no connection has, in file order. */
export function unknownConnections(bot: BotDefinition, connections: Connection[]): string[] {
  const known = new Set(connections.map((connection) => connection.name));
  return bot.connections.filter((name) => !known.has(name));
}

/** Drops blank lines at both ends and trailing whitespace; an indented first line stays as written. */
function trimBlankLines(lines: string[]): string {
  const first = lines.findIndex((line) => line.trim() !== "");
  return first === -1 ? "" : lines.slice(first).join("\n").trimEnd();
}
