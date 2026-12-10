import {
  CoreError,
  errorMessage,
  type FireVia,
  nextRun,
  type RunBotRequest,
  type RunScheduleResponse,
  type Schedule,
  type SkipReason,
  type Task,
} from "@agnostic/core";
import type { DaemonContext } from "./app.js";
import { OPEN, openRuns } from "./bot-guard.js";
import { startBotRun } from "./bot-start.js";
import { readBot } from "./bots.js";
import { scheduleRow } from "./schedules.js";

type Skip = { reason: SkipReason; code: string | null; message: string; taskId: string | null };

/**
 * One fire that nobody asked for at this moment: a timer, a watch or a catch-up. The run it
 * started, or why it started none, is the schedule's event (picks 7 and 10). Either way the next
 * slot is written, or an `every` whose bot is busy would fire again at once. Null when the row was
 * removed while the run started.
 */
export async function fireSchedule(
  ctx: DaemonContext,
  schedule: Schedule,
  via: Exclude<FireVia, "run-now">,
): Promise<Schedule | null> {
  const next = nextRun(schedule.trigger, ctx.clock.now())?.toISOString() ?? null;
  const outcome = await startOrSkip(ctx, schedule);
  return afterRun(ctx, schedule.id, (current) => {
    const at = ctx.clock.now().toISOString();
    const nextRunAt = current.enabled ? next : null;
    return "reason" in outcome
      ? ctx.ledger.schedules.recordSkipped(schedule.id, { ...outcome, at, nextRunAt })
      : ctx.ledger.schedules.recordFired(schedule.id, { taskId: outcome.id, at, via, nextRunAt });
  });
}

/**
 * Pick 9: a quiet watch fires only while its bot has no run open and once `gapMs` has passed since
 * its last run started and ended. A change inside that window is dropped, not deferred, and leaves
 * no event: that is how the bot's own writes to the folder start nothing.
 */
export async function fireOnChange(
  ctx: DaemonContext,
  id: string,
  closed: () => boolean,
): Promise<void> {
  const schedule = ctx.ledger.schedules.get(id);
  if (closed() || schedule?.enabled !== true || schedule.trigger.kind !== "watch") {
    return;
  }
  const held = await heldBack(ctx, schedule, schedule.trigger.gapMs);
  if (held !== null) {
    ctx.log.info(`schedule ${id} change dropped: ${held}`, { scheduleId: id });
    return;
  }
  await fireSchedule(ctx, schedule, "watch");
}

/** Why a watch change may not fire now, or null when it may. */
async function heldBack(
  ctx: DaemonContext,
  schedule: Schedule,
  gapMs: number,
): Promise<string | null> {
  if ((await openRuns(ctx, { name: schedule.bot }))[0] !== undefined) {
    return "the bot has a run open";
  }
  const last = schedule.lastTaskId === null ? null : ctx.ledger.tasks.get(schedule.lastTaskId);
  // The last run is closed here, so its `updatedAt` is when it ended.
  const since = Math.max(
    ...[schedule.lastRunAt, last?.updatedAt ?? null].flatMap((at) =>
      at === null ? [] : [Date.parse(at)],
    ),
  );
  return ctx.clock.now().getTime() - since < gapMs ? "inside the gap after its last run" : null;
}

/**
 * The user's own fire: a refusal is the HTTP answer, and the next slot stays where it is. A run
 * that started is answered even when the row was removed meanwhile, with the row as last read.
 */
export async function runScheduleNow(
  ctx: DaemonContext,
  schedule: Schedule,
): Promise<RunScheduleResponse> {
  const { task } = await startBotRun(ctx, schedule.bot, runRequest(schedule), {
    exclusive: false,
  });
  const fired = afterRun(ctx, schedule.id, (current) =>
    ctx.ledger.schedules.recordFired(schedule.id, {
      taskId: task.id,
      at: ctx.clock.now().toISOString(),
      via: "run-now",
      nextRunAt: current.nextRunAt,
    }),
  );
  return { schedule: await scheduleRow(ctx, fired ?? schedule), task, attach: null };
}

/** The run a fire started, or why it started none; only the schedule's own write may throw after. */
async function startOrSkip(ctx: DaemonContext, schedule: Schedule): Promise<Task | Skip> {
  try {
    return await startUnlessOpen(ctx, schedule);
  } catch (cause) {
    return skipFor(ctx, schedule, cause);
  }
}

/** Never queued: a fire while the bot is at work is skipped, whoever started that run. */
async function startUnlessOpen(ctx: DaemonContext, schedule: Schedule): Promise<Task | Skip> {
  const bot = await readBot(ctx, schedule.bot);
  // The cheap early answer; the insert's transaction is what decides (`exclusive`).
  const open = (await openRuns(ctx, bot))[0];
  if (open !== undefined) {
    return runOpen(bot.name, open.id);
  }
  return (await startBotRun(ctx, schedule.bot, runRequest(schedule), { exclusive: true })).task;
}

function skipFor(ctx: DaemonContext, schedule: Schedule, cause: unknown): Skip {
  if (cause instanceof CoreError && cause.code === "bot-run-open") {
    // The same event as the early answer's: which check saw the open run is not the user's concern.
    const open = ctx.ledger.tasks.list({ bot: schedule.bot, status: OPEN })[0];
    return runOpen(schedule.bot, open?.id ?? null);
  }
  if (!(cause instanceof CoreError)) {
    ctx.log.error("schedule fire failed", {
      scheduleId: schedule.id,
      message: errorMessage(cause),
    });
  }
  return skipOf(cause);
}

/**
 * A run's start awaits, and the row may change meanwhile: read it again right before the write, so
 * a pause keeps its null `nextRunAt` and a timer's new slot is not overwritten. A removed row gets
 * no write.
 */
function afterRun(
  ctx: DaemonContext,
  id: string,
  write: (current: Schedule) => Schedule,
): Schedule | null {
  const current = ctx.ledger.schedules.get(id);
  if (current === null) {
    ctx.log.info(`schedule ${id} removed during its run`, { scheduleId: id });
    return null;
  }
  return write(current);
}

function runOpen(bot: string, taskId: string | null): Skip {
  const message = `bot ${bot} has a run open${taskId === null ? "" : `: ${taskId}`}`;
  return { reason: "run-open", code: null, message, taskId };
}

/** What `agn bot run --repo <id> --prompt <text>` would send; every other limit is the bot's. */
function runRequest(schedule: Schedule): RunBotRequest {
  return {
    ...(schedule.prompt === null ? {} : { prompt: schedule.prompt }),
    ...(schedule.repoId === null ? {} : { repo: schedule.repoId }),
  };
}

function skipOf(cause: unknown): Skip {
  const message = errorMessage(cause);
  if (!(cause instanceof CoreError)) {
    return { reason: "refused", code: null, message, taskId: null };
  }
  return { reason: reasonFor(cause.code), code: cause.code, message, taskId: null };
}

/** `readBot`'s refusals say the bot is not there to run; anything after it is a refusal. */
function reasonFor(code: string): SkipReason {
  switch (code) {
    case "bot-not-found":
    case "memory-not-set":
      return "bot-missing";
    case "bot-file-invalid":
      return "bot-invalid";
    default:
      return "refused";
  }
}
