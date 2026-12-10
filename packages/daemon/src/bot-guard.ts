import type { BotDefinition, Task } from "@agnostic/core";
import type { Ledger } from "@agnostic/ledger";
import { DaemonError } from "./error.js";

export const OPEN: Task["status"][] = ["queued", "running", "waiting"];

type GuardContext = { ledger: Ledger; lifecycle: { reconcile(task: Task): Promise<Task> } };

/**
 * Pick 21: a bot's open runs, wherever they run, are at most its `maxRunning`. The insert of a bot
 * run calls this inside its transaction, so two runs posted at once cannot both see a free slot.
 * `exclusive` is a schedule fire's rule (pick 7): any open run of the bot refuses it.
 */
export function assertBotSlotFree(
  ledger: Ledger,
  bot: BotDefinition,
  opts: { exclusive: boolean },
): void {
  const open = ledger.tasks.list({ bot: bot.name, status: OPEN });
  if (opts.exclusive && open[0] !== undefined) {
    throw new DaemonError(`bot ${bot.name} already has an open run ${open[0].id}`, {
      code: "bot-run-open",
      hint: `Wait for it to end, or run \`agn stop ${open[0].id}\`.`,
    });
  }
  if (open.length < bot.limits.maxRunning) {
    return;
  }
  throw new DaemonError(`bot ${bot.name} already has ${open.length} runs open`, {
    code: "bot-max-running",
    hint: `Wait for one to end, or run \`agn stop ${open[0]?.id ?? "<id>"}\`; maxRunning in ${bot.file} sets the limit.`,
  });
}

/** A bot's open runs, each reconciled first so a run whose process died unseen is not counted. */
export async function openRuns(
  ctx: GuardContext,
  bot: Pick<BotDefinition, "name">,
): Promise<Task[]> {
  for (const task of ctx.ledger.tasks.list({ bot: bot.name, status: OPEN })) {
    await ctx.lifecycle.reconcile(task);
  }
  return ctx.ledger.tasks.list({ bot: bot.name, status: OPEN });
}

/** The early check: a run whose process died unseen must not hold a slot. */
export async function assertBotBelowMax(ctx: GuardContext, bot: BotDefinition): Promise<void> {
  await openRuns(ctx, bot);
  assertBotSlotFree(ctx.ledger, bot, { exclusive: false });
}
