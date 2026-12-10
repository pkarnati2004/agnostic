import {
  type AddScheduleRequest,
  type BotRow,
  CoreError,
  isDirectory,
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
import { assertWatchPath } from "./schedule-watch.js";

/**
 * Pick 12: everything a fire would refuse that can be known now is refused now, so a typo is an
 * answer today rather than a skipped run tomorrow. The limits are checked again at every fire.
 */
export async function addSchedule(
  ctx: DaemonContext,
  req: AddScheduleRequest,
): Promise<ScheduleRow> {
  await assertTriggerAccepted(ctx, req.trigger, req.catchUp === true);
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
  const schedules = ctx.ledger.schedules.list();
  const problem = await problems(ctx, schedules);
  return schedules.map((schedule) => ({ ...schedule, problem: problem(schedule) }));
}

export async function scheduleRow(ctx: DaemonContext, schedule: Schedule): Promise<ScheduleRow> {
  return { ...schedule, problem: (await problems(ctx, [schedule]))(schedule) };
}

/**
 * Why the next fire of a schedule would start nothing, read once for every row: the bot files,
 * the repo rows and the watched folders as they are now. Nothing pauses a schedule on its own
 * (pick 10).
 */
async function problems(
  ctx: DaemonContext,
  schedules: Schedule[],
): Promise<(schedule: Schedule) => string | null> {
  const bots = await readBotRows(ctx);
  const missing = await missingWatchPaths(schedules);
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
    if (repo?.status === "archived") {
      return "repo closed";
    }
    return schedule.trigger.kind === "watch" && missing.has(schedule.trigger.path)
      ? "watch path missing"
      : null;
  };
}

/** The watched folders not on disk; the watch itself keeps polling for the folder's return. */
async function missingWatchPaths(schedules: Schedule[]): Promise<Set<string>> {
  const missing = new Set<string>();
  for (const { trigger } of schedules) {
    // A folder the daemon cannot read is as good as missing to its watch.
    if (trigger.kind === "watch" && !(await isDirectory(trigger.path))) {
      missing.add(trigger.path);
    }
  }
  return missing;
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

async function assertTriggerAccepted(
  ctx: DaemonContext,
  trigger: Trigger,
  catchUp: boolean,
): Promise<void> {
  if (trigger.kind === "watch" && trigger.gapMs < trigger.quietMs) {
    throw new DaemonError(`gap ${trigger.gapMs} ms is shorter than quiet ${trigger.quietMs} ms`, {
      code: "schedule-trigger-invalid",
      hint: "Set the gap to at least the quiet period.",
    });
  }
  if (trigger.kind === "watch") {
    await assertWatchPath(ctx.paths, trigger.path);
  }
  if (catchUp && trigger.kind !== "daily") {
    throw new DaemonError(`catchUp applies to daily triggers only, not ${trigger.kind}`, {
      code: "schedule-trigger-invalid",
      hint: "Leave out catchUp; it is for daily triggers only.",
    });
  }
}
