import type { Schedule } from "@agnostic/core";
import { afterEach, describe, expect, it } from "vitest";
import type { DaemonContext } from "./app.js";
import { createScheduler, MAX_ARM_MS } from "./scheduler.js";
import { fakeClock } from "./test-clock.js";
import {
  createScheduleDaemon,
  EVERY_MINUTE,
  MINUTE,
  type ScheduleFixture,
  START,
} from "./test-schedule.js";

let fx: ScheduleFixture | null = null;

afterEach(async () => {
  await fx?.close();
  fx = null;
});

async function daemon(opts: Parameters<typeof createScheduleDaemon>[0] = {}) {
  fx = await createScheduleDaemon(opts);
  return fx;
}

const at = (ms: number) => new Date(START.getTime() + ms).toISOString();
const EVERY_TWO = { kind: "every", everyMs: 2 * MINUTE };
const WEEK = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

/** `HH:MM` in the process's zone, `hours` after the start. */
function localTime(hours: number): string {
  const when = new Date(START.getTime() + hours * 60 * MINUTE);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(when.getHours())}:${pad(when.getMinutes())}`;
}

describe("two schedules due at one tick", () => {
  it("both fire when they are for two bots", async () => {
    const fx = await daemon();
    await fx.writeBot("other", "---\nprofile: claude-code\n---\nRead the outbox.\n");
    await fx.added({ trigger: EVERY_MINUTE });
    await fx.added({ bot: "other", trigger: EVERY_MINUTE });
    await fx.clock.advance(MINUTE);
    const fired = fx.events("schedule.fired");
    expect(fired.map((event) => event.payload.bot).sort()).toEqual(["daily", "other"]);
    expect(fx.events("schedule.skipped")).toHaveLength(0);
    for (const event of fired) {
      await fx.settled(event.taskId ?? "", "done");
    }
  });

  it("starts one run when they are for the same bot, and skips the other as run-open", async () => {
    const fx = await daemon({ env: { BOT_SLEEP: "30" } });
    await fx.added({ trigger: EVERY_MINUTE });
    await fx.added({ trigger: EVERY_MINUTE });
    await fx.clock.advance(MINUTE);
    const [run] = fx.runs();
    expect(fx.runs()).toHaveLength(1);
    expect(fx.events("schedule.fired")).toHaveLength(1);
    const skips = fx.events("schedule.skipped");
    expect(skips).toHaveLength(1);
    expect(skips[0]?.payload).toMatchObject({ reason: "run-open", taskId: run?.id });
    await fx.post(`/tasks/${run?.id}/stop`);
    await fx.settled(run?.id ?? "", "stopped");
  });
});

describe("removing a schedule that is armed", () => {
  it("re-arms for the schedule left, and the removed one never fires", async () => {
    const fx = await daemon();
    const first = await fx.added({ trigger: EVERY_MINUTE });
    const second = await fx.added({ trigger: EVERY_TWO });
    await fx.post(`/schedules/${first.id}`, "DELETE");
    expect(fx.clock.pending()).toBe(1);
    await fx.clock.advance(MINUTE);
    expect(fx.runs()).toHaveLength(0);
    await fx.clock.advance(MINUTE);
    expect(fx.runs()).toHaveLength(1);
    expect(fx.events("schedule.fired")[0]?.payload.scheduleId).toBe(second.id);
    await fx.settled(fx.runs()[0]?.id ?? "", "done");
  });
});

describe("the timer's hour limit", () => {
  it("re-arms in one-hour steps for a daily six hours away, and fires on the sixth", async () => {
    const fx = await daemon();
    const schedule = await fx.added({
      trigger: { kind: "daily", time: localTime(6), weekdays: WEEK },
    });
    for (let hour = 1; hour <= 5; hour += 1) {
      await fx.clock.advance(MAX_ARM_MS);
      expect(fx.clock.pending()).toBe(1);
      expect(fx.runs()).toHaveLength(0);
    }
    await fx.clock.advance(MAX_ARM_MS);
    expect(fx.runs()).toHaveLength(1);
    expect(fx.events("schedule.fired")[0]).toMatchObject({ ts: at(6 * MAX_ARM_MS) });
    expect(fx.clock.pending()).toBe(1);
    expect(Date.parse(fx.daemon.ledger.schedules.get(schedule.id)?.nextRunAt ?? "")).toBe(
      START.getTime() + 30 * MAX_ARM_MS,
    );
    await fx.settled(fx.runs()[0]?.id ?? "", "done");
  });
});

describe("close and start", () => {
  it("arms nothing for a change before start, and arms the timer once started", async () => {
    const row: Schedule = {
      id: "s1",
      bot: "daily",
      trigger: EVERY_MINUTE,
      enabled: true,
      catchUp: false,
      repoId: null,
      prompt: null,
      nextRunAt: at(MINUTE),
      createdAt: at(0),
      updatedAt: at(0),
      lastRunAt: null,
      lastTaskId: null,
    };
    const clock = fakeClock(START);
    const ctx = {
      clock,
      log: { error: () => undefined },
      ledger: { schedules: { list: () => [row], get: () => row } },
    } as unknown as DaemonContext;
    const scheduler = createScheduler(ctx);
    await scheduler.changed("s1");
    expect(clock.pending()).toBe(0);
    await scheduler.start();
    expect(clock.pending()).toBe(1);
    await scheduler.start();
    expect(clock.pending()).toBe(1);
    await scheduler.close();
    expect(clock.pending()).toBe(0);
    await scheduler.changed("s1");
    expect(clock.pending()).toBe(0);
  });
});
