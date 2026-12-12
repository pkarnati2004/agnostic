import type { BotRow, ScheduleRow } from "@agnostic/core";
import { formatTrigger } from "@agnostic/core/browser";
import type { RowLine } from "./row-lines";

/**
 * What a bot row says under its name, the first that applies: why its file does not parse, how
 * many of its runs are open, when its enabled schedules fire, else the profile it runs with.
 */
export function botSecondLine(bot: BotRow, schedules: ScheduleRow[]): RowLine {
  if (bot.problem !== null) {
    return { text: bot.problem, mono: false, tone: "failed" };
  }
  if (bot.openRuns > 0) {
    return { text: `${bot.openRuns} running`, mono: false, tone: "muted" };
  }
  const triggers = schedules
    .filter((row) => row.bot === bot.name && row.enabled)
    .map((row) => formatTrigger(row.trigger));
  if (triggers.length > 0) {
    return { text: triggers.join(", "), mono: false, tone: "muted" };
  }
  return { text: bot.profile, mono: true, tone: "muted" };
}
