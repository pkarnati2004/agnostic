import type { BotDefinition, Task } from "@agnostic/core";
import type { Ledger } from "@agnostic/ledger";
import { DaemonError } from "./error.js";

const OPEN: Task["status"][] = ["queued", "running", "waiting"];

/**
 * Pick 21: a bot's open runs, wherever they run, are at most its `maxRunning`. The insert of a bot
 * run calls this inside its transaction, so two runs posted at once cannot both see a free slot.
 */
export function assertBotSlotFree(ledger: Ledger, bot: BotDefinition): void {
  const open = ledger.tasks.list({ bot: bot.name, status: OPEN });
  if (open.length < bot.limits.maxRunning) {
    return;
  }
  throw new DaemonError(`bot ${bot.name} already has ${open.length} runs open`, {
    code: "bot-max-running",
    hint: `Wait for one to end, or run \`agn stop ${open[0]?.id ?? "<id>"}\`; maxRunning in ${bot.file} sets the limit.`,
  });
}

/** The early check: a run whose process died unseen must not hold a slot, so each is reconciled. */
export async function assertBotBelowMax(
  ctx: { ledger: Ledger; lifecycle: { reconcile(task: Task): Promise<Task> } },
  bot: BotDefinition,
): Promise<void> {
  for (const task of ctx.ledger.tasks.list({ bot: bot.name, status: OPEN })) {
    await ctx.lifecycle.reconcile(task);
  }
  assertBotSlotFree(ctx.ledger, bot);
}
