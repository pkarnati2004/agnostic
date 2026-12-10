import { type BotPromptInput, CoreError, type Limits, type Task } from "@agnostic/core";
import type { DaemonContext } from "./app.js";
import { readBot } from "./bots.js";

/** Read when the bot was deleted or the memory folder unset since the run began. */
const GONE = new Set(["bot-not-found", "memory-not-set"]);

/**
 * The bot's instructions for a run's prompt, read from its file at launch like the note, so a fresh
 * resume carries the current text. A file gone since the run began leaves the section out.
 */
export async function botPromptInput(
  ctx: DaemonContext,
  task: Task,
): Promise<BotPromptInput | null> {
  if (task.bot === null) {
    return null;
  }
  try {
    const bot = await readBot(ctx, task.bot);
    return { name: bot.name, instructions: bot.instructions, rules: botRules(bot.limits) };
  } catch (cause) {
    if (cause instanceof CoreError && GONE.has(cause.code)) {
      ctx.log.warn("bot file missing", { taskId: task.id, bot: task.bot, code: cause.code });
      return null;
    }
    throw cause;
  }
}

/** agn has no push or pull request action a bot can call, so these two limits are prompt lines. */
function botRules(limits: Limits): string[] {
  if (!limits.allowPush && !limits.allowPr) {
    return ["Do not push or open a pull request."];
  }
  if (!limits.allowPush) {
    return ["Do not push."];
  }
  return limits.allowPr ? [] : ["Do not open a pull request."];
}
