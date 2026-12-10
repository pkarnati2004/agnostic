import {
  type AddScheduleRequest,
  type BotRow,
  CoreError,
  newId,
  nextRun,
  type Schedule,
  type ScheduleRow,
  type Trigger,
} from "@agnostic/core";
import type { DaemonContext } from "./app.js";
import { assertBotMayRun } from "./bot-start.js";
import { botRows, readBot } from "./bots.js";
import { DaemonError } from "./error.js";
import { assertRepoUsable } from "./repo-guard.js";

/**
 * Pick 12: everything a fire would refuse that can be known now is refused now, so a typo is an
 * answer today rather than a skipped run tomorrow. The limits are checked again at every fire.
 */
export async function addSchedule(
  ctx: DaemonContext,
  req: AddScheduleRequest,
): Promise<ScheduleRow> {
  assertTriggerAccepted(req.trigger, req.catchUp === true);
  const bot = await readBot(ctx, req.bot);
  const repo = req.repo === undefined ? null : assertBotMayRun(ctx, bot, req.repo);
  if (repo !== null) {
    // The same refusal a fire would record: removed, closed, or a folder not on disk.
    await assertRepoUsable(repo);
  }
  const now = ctx.clock.now();
  const at = now.toISOString();
  const schedule = ctx.ledger.schedules.insert({
    id: newId(),
    bot: bot.name,
    trigger: req.trigger,
    enabled: true,
    catchUp: req.catchUp === true,
    repoId: repo?.id ?? null,
    prompt: req.prompt ?? null,
    nextRunAt: nextRun(req.trigger, now)?.toISOString() ?? null,
    createdAt: at,
    updatedAt: at,
  });
  await ctx.scheduler.changed(schedule.id);
  return scheduleRow(ctx, schedule);
}

/** Pause and resume; a resume counts the next slot from now, never from before the pause. */
export async function setScheduleEnabled(
  ctx: DaemonContext,
  id: string,
  enabled: boolean,
): Promise<ScheduleRow> {
  const current = ctx.ledger.schedules.get(id);
  const now = ctx.clock.now();
  const next = enabled && current !== null ? nextRun(current.trigger, now) : null;
  const schedule = ctx.ledger.schedules.setEnabled(
    id,
    enabled,
    next?.toISOString() ?? null,
    now.toISOString(),
  );
  await ctx.scheduler.changed(id);
  return scheduleRow(ctx, schedule);
}

export async function removeSchedule(ctx: DaemonContext, id: string): Promise<ScheduleRow> {
  const schedule = ctx.ledger.schedules.remove(id, ctx.clock.now().toISOString());
  await ctx.scheduler.changed(id);
  return scheduleRow(ctx, schedule);
}

export async function scheduleRows(ctx: DaemonContext): Promise<ScheduleRow[]> {
  const problem = await problems(ctx);
  return ctx.ledger.schedules
    .list()
    .map((schedule) => ({ ...schedule, problem: problem(schedule) }));
}

export async function scheduleRow(ctx: DaemonContext, schedule: Schedule): Promise<ScheduleRow> {
  return { ...schedule, problem: (await problems(ctx))(schedule) };
}

/**
 * Why the next fire of a schedule would start nothing, read once for every row: the bot files
 * and the repo rows as they are now. Nothing pauses a schedule on its own (pick 10).
 */
async function problems(ctx: DaemonContext): Promise<(schedule: Schedule) => string | null> {
  const bots = await readBotRows(ctx);
  return (schedule) => {
    if (bots === null) {
      return "no memory folder set";
    }
    const bot = bots.find((row) => row.name === schedule.bot);
    if (bot === undefined) {
      return "bot missing";
    }
    if (bot.problem !== null) {
      return bot.problem;
    }
    const repo = schedule.repoId === null ? null : ctx.ledger.repos.get(schedule.repoId);
    if (repo?.status === "removed") {
      return "repo removed";
    }
    return repo?.status === "archived" ? "repo closed" : null;
  };
}

/** Null when there is no memory folder, so no bot can be read. */
async function readBotRows(ctx: DaemonContext): Promise<BotRow[] | null> {
  try {
    return await botRows(ctx);
  } catch (cause) {
    if (cause instanceof CoreError && cause.code === "memory-not-set") {
      return null;
    }
    throw cause;
  }
}

function assertTriggerAccepted(trigger: Trigger, catchUp: boolean): void {
  if (trigger.kind === "watch") {
    throw new DaemonError("watch triggers land in the next chunk", {
      code: "schedule-trigger-invalid",
      hint: "Use a daily or an every trigger.",
    });
  }
  if (catchUp && trigger.kind !== "daily") {
    throw new DaemonError(`catchUp applies to daily triggers only, not ${trigger.kind}`, {
      code: "schedule-trigger-invalid",
      hint: "Leave out catchUp; it is for daily triggers only.",
    });
  }
}
