import { type BotRow, LimitsSchema } from "@agnostic/core";
import { renderFields } from "./fields.js";
import { type Column, renderTable } from "./table.js";

const DEFAULTS = LimitsSchema.parse({});

/** `agn bot list`: one row per file; a file that does not parse says why on its own row. */
export function botTable(bots: BotRow[]): string[] {
  const good = (bot: BotRow, value: (bot: BotRow) => string): string =>
    bot.problem === null ? value(bot) : "";
  const columns: Column<BotRow>[] = [
    { header: "name", value: (bot) => bot.name },
    { header: "profile", value: (bot) => good(bot, (b) => b.profile) },
    { header: "repos", value: (bot) => good(bot, repos) },
    { header: "connections", value: (bot) => good(bot, (b) => b.connections.join(",") || "-") },
    { header: "limits", value: (bot) => good(bot, limitsCell) },
    { header: "runs", value: (bot) => good(bot, (b) => String(b.openRuns)), align: "right" },
  ];
  const lines = renderTable(bots, columns);
  const width = Math.max(4, ...bots.map((bot) => [...bot.name].length));
  return lines.map((line, index) => {
    const bot = index === 0 ? undefined : bots[index - 1];
    return bot === undefined || bot.problem === null
      ? line
      : `${bot.name.padEnd(width)}  invalid: ${bot.problem}`;
  });
}

/** What the bot may do beyond the defaults; `-` when it keeps every one. */
function limitsCell(bot: BotRow): string {
  const { limits } = bot;
  const lifted = [
    limits.permissionMode === DEFAULTS.permissionMode ? null : limits.permissionMode,
    limits.allowPush ? "push" : null,
    limits.allowPr ? "pr" : null,
    limits.allowIgnoreBudget ? "budget" : null,
    limits.allowSkipTests ? "skip-tests" : null,
    limits.maxRunning === DEFAULTS.maxRunning ? null : `max ${limits.maxRunning}`,
  ].filter((cell) => cell !== null);
  return lifted.join(",") || "-";
}

/** `agn bot show`: every front-matter key, the open runs, a blank line, then the instructions. */
export function botDetail(bot: BotRow): string[] {
  const { limits } = bot;
  const fields: [string, string][] = [
    ["profile", bot.profile],
    ["connections", connectionsCell(bot)],
    ...(bot.connections.length === 0
      ? []
      : [["delivery", "not delivered until secrets land"] as [string, string]]),
    ["repos", repos(bot)],
    ["maxRunning", String(limits.maxRunning)],
    ["permissionMode", limits.permissionMode],
    ["allowIgnoreBudget", String(limits.allowIgnoreBudget)],
    ["allowSkipTests", String(limits.allowSkipTests)],
    ["allowPush", String(limits.allowPush)],
    ["allowPr", String(limits.allowPr)],
    ["open runs", String(bot.openRuns)],
  ];
  return [...renderFields(fields), "", ...bot.instructions.split("\n")];
}

function connectionsCell(bot: BotRow): string {
  if (bot.connections.length === 0) {
    return "-";
  }
  const unknown = new Set(bot.unknownConnections);
  return bot.connections
    .map((name) => `${name} (${unknown.has(name) ? "unknown" : "set"})`)
    .join(", ");
}

function repos(bot: BotRow): string {
  const { repos } = bot.limits;
  return repos === "all" ? "all" : repos.join(",") || "none";
}
