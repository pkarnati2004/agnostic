import { errorMessage, nextRun, type Schedule } from "@agnostic/core";
import type { DaemonContext } from "./app.js";
import type { ClockTimer } from "./clock.js";
import { fireOnChange, fireSchedule } from "./schedule-fire.js";
import { createWatch, type WatchHandle } from "./schedule-watch.js";

/** The longest one timer is armed for: a laptop that slept wakes into a re-check, not a stale timer. */
export const MAX_ARM_MS = 60 * 60_000;

/** The soonest a pass re-arms after a fire whose write threw: a failing row is retried, not spun on. */
export const RETRY_ARM_MS = 30_000;

/** How late a fire may still start; past it the slot is missed (pick 6). */
export const LATE_FIRE_MS = 60 * 60_000;

export type Scheduler = {
  /** After the start chain: the missed pass of pick 6, the first timer, and every enabled watch. */
  start(): Promise<void>;
  /**
   * Called after every write to a schedule, so the timer points at the nearest slot and the
   * schedule's watch is open exactly while it is an enabled watch.
   */
  changed(id: string): Promise<void>;
  /** Clears the timer and closes every watch; a fire already in flight finishes, none after it. */
  close(): Promise<void>;
};

/**
 * One timer for every time schedule, armed for the nearest `nextRunAt` (pick 5), and one watch per
 * enabled watch schedule (pick 9). Passes and watch fires run one after another, never two at
 * once, so two schedules of one bot due together cannot both see it idle.
 */
export function createScheduler(ctx: DaemonContext): Scheduler {
  let started = false;
  let closed = false;
  let timer: ClockTimer | null = null;
  let passes: Promise<void> = Promise.resolve();
  const failed = (cause: unknown): void => {
    ctx.log.error("schedule pass failed", { message: errorMessage(cause) });
  };
  const queue = (work: () => Promise<unknown>): Promise<void> => {
    passes = passes.then(work).then(() => undefined, failed);
    return passes;
  };
  const arm = (floorMs = 0): void => {
    if (timer !== null) {
      ctx.clock.clearTimeout(timer);
      timer = null;
    }
    const wait = started && !closed ? nextWait(ctx, floorMs) : null;
    // The pass is returned so a test clock can wait for it; a real timer drops it.
    if (wait !== null) {
      timer = ctx.clock.setTimeout(() => {
        timer = null;
        return pass();
      }, wait);
    }
  };

  // A pass that failed re-arms no sooner than RETRY_ARM_MS; one that cannot re-arm waits for the
  // next change.
  const pass = (): Promise<void> =>
    queue(async () => arm((await passOk(ctx, () => closed, failed)) ? 0 : RETRY_ARM_MS));

  const fireWatch = (id: string) => queue(() => fireOnChange(ctx, id, () => closed));
  const watches = createWatches(ctx, () => started && !closed, fireWatch);
  return {
    start: async () => {
      if (started || closed) {
        return;
      }
      started = true;
      watches.openAll();
      await pass();
    },
    // Never rejects: the write that called it is committed, so its answer is not a 500.
    changed: async (id) => {
      try {
        arm();
        watches.sync(id);
      } catch (cause) {
        failed(cause);
      }
    },
    close: async () => {
      closed = true;
      arm();
      watches.closeAll();
      await passes;
    },
  };
}

/**
 * One watch per enabled watch schedule (pick 9), opened and closed as its row changes. None opens
 * before the scheduler starts, which opens them all, or after it closes.
 */
function createWatches(
  ctx: DaemonContext,
  live: () => boolean,
  onQuiet: (id: string) => Promise<void>,
) {
  const open = new Map<string, WatchHandle>();
  const sync = (id: string): void => {
    const schedule = ctx.ledger.schedules.get(id);
    const trigger = live() && schedule?.enabled === true ? schedule.trigger : null;
    if (trigger?.kind !== "watch") {
      open.get(id)?.close();
      open.delete(id);
      return;
    }
    // An open watch is kept as is: a trigger edit (no route does one today) must close and reopen it.
    if (!open.has(id)) {
      const { path, quietMs } = trigger;
      const watch = ctx.watch === undefined ? {} : { watch: ctx.watch };
      // The fire is returned so a test clock can wait for it; a real timer drops it.
      const fire = () => onQuiet(id);
      open.set(
        id,
        createWatch({ path, quietMs, clock: ctx.clock, log: ctx.log, onQuiet: fire, ...watch }),
      );
    }
  };
  return {
    sync,
    openAll: (): void => {
      for (const { id } of ctx.ledger.schedules.list({ enabled: true })) {
        sync(id);
      }
    },
    closeAll: (): void => {
      for (const watch of open.values()) {
        watch.close();
      }
      open.clear();
    },
  };
}

/** How long the next timer waits, at least `floorMs`; null when no enabled schedule has a slot. */
function nextWait(ctx: DaemonContext, floorMs: number): number | null {
  const due = ctx.ledger.schedules
    .list({ enabled: true })
    .flatMap((schedule) => (schedule.nextRunAt === null ? [] : [Date.parse(schedule.nextRunAt)]));
  if (due.length === 0) {
    return null;
  }
  return Math.min(Math.max(Math.min(...due) - ctx.clock.now().getTime(), floorMs), MAX_ARM_MS);
}

/** False when the pass, or any fire in it, threw; each failure is logged. */
async function passOk(
  ctx: DaemonContext,
  closed: () => boolean,
  failed: (cause: unknown) => void,
): Promise<boolean> {
  try {
    return await fireDue(ctx, closed);
  } catch (cause) {
    failed(cause);
    return false;
  }
}

/**
 * Every enabled time schedule whose slot has come, one at a time; a row that fails is logged, and
 * the answer is false so the next timer waits before retrying it.
 */
async function fireDue(ctx: DaemonContext, closed: () => boolean): Promise<boolean> {
  let ok = true;
  for (const { id } of ctx.ledger.schedules.list({ enabled: true })) {
    if (closed()) {
      return ok;
    }
    // Read again: an earlier fire in this pass took time, and the row may have changed meanwhile.
    const schedule = ctx.ledger.schedules.get(id);
    if (schedule?.enabled !== true || !isDue(schedule, ctx.clock.now())) {
      continue;
    }
    try {
      await fireOrMiss(ctx, schedule);
    } catch (cause) {
      ok = false;
      ctx.log.error("schedule not fired", { scheduleId: id, message: errorMessage(cause) });
    }
  }
  return ok;
}

function isDue(schedule: Schedule, now: Date): boolean {
  return schedule.nextRunAt !== null && Date.parse(schedule.nextRunAt) <= now.getTime();
}

/**
 * Pick 6: within an hour of its slot a schedule fires late; past that the slot is missed, and
 * however many slots went by it is one `missed` event. Only a daily with `catchUp` then runs once;
 * an `every` counts its next slot from now.
 */
async function fireOrMiss(ctx: DaemonContext, schedule: Schedule): Promise<void> {
  const now = ctx.clock.now();
  const dueAt = schedule.nextRunAt ?? now.toISOString();
  if (now.getTime() - Date.parse(dueAt) <= LATE_FIRE_MS) {
    await fireSchedule(ctx, schedule, "timer");
    return;
  }
  const caughtUp = schedule.trigger.kind === "daily" && schedule.catchUp;
  const missed = ctx.ledger.schedules.recordMissed(schedule.id, {
    dueAt,
    caughtUp,
    at: now.toISOString(),
    nextRunAt: nextRun(schedule.trigger, now)?.toISOString() ?? null,
  });
  if (caughtUp) {
    await fireSchedule(ctx, missed, "catch-up");
  }
}
