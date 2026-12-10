import { afterEach, describe, expect, it } from "vitest";
import { MAX_ARM_MS } from "./scheduler.js";
import {
  createScheduleDaemon,
  EVERY_MINUTE,
  MINUTE,
  type ScheduleFixture,
  START,
} from "./test-schedule.js";

// The scheduler on a fake clock: every fire is a real bot run of the fake one-shot harness.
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

describe("an every schedule", () => {
  it("is created with its next slot one interval from now, stamped by the clock", async () => {
    const fx = await daemon();
    const response = await fx.add({ trigger: EVERY_MINUTE });
    expect(response.status).toBe(201);
    const { schedule } = (await response.json()) as { schedule: Record<string, unknown> };
    expect(schedule).toMatchObject({
      bot: "daily",
      enabled: true,
      catchUp: false,
      nextRunAt: at(MINUTE),
      createdAt: at(0),
      updatedAt: at(0),
      lastRunAt: null,
      problem: null,
    });
    const [created] = fx.events("schedule.created");
    expect(created?.ts).toBe(at(0));
    expect(created?.payload.schedule.id).toBe(schedule.id);
  });

  it("starts one bot run on its tick and records it", async () => {
    const fx = await daemon();
    const schedule = await fx.added({ trigger: EVERY_MINUTE });
    await fx.clock.advance(MINUTE);
    const [run] = fx.runs();
    expect(fx.runs()).toHaveLength(1);
    expect(run).toMatchObject({ origin: "bot", bot: "daily" });
    const [fired] = fx.events("schedule.fired");
    expect(fired).toMatchObject({ taskId: run?.id, ts: at(MINUTE) });
    expect(fired?.payload).toEqual({ scheduleId: schedule.id, bot: "daily", via: "timer" });
    expect(fx.daemon.ledger.schedules.get(schedule.id)).toMatchObject({
      lastTaskId: run?.id,
      lastRunAt: at(MINUTE),
      nextRunAt: at(2 * MINUTE),
      updatedAt: at(MINUTE),
    });
    await fx.settled(run?.id ?? "", "done");
  });

  it("fires once a minute for ten minutes, never two at once", async () => {
    const fx = await daemon();
    await fx.added({ trigger: EVERY_MINUTE });
    for (let minute = 1; minute <= 10; minute += 1) {
      await fx.clock.advance(MINUTE);
      const [latest] = fx.runs();
      expect(fx.runs()).toHaveLength(minute);
      // Each run ends before the next tick, so no tick finds the bot busy.
      await fx.settled(latest?.id ?? "", "done");
    }
    expect(fx.events("schedule.fired")).toHaveLength(10);
    expect(fx.events("schedule.skipped")).toHaveLength(0);
  });
});

describe("pause, resume and remove", () => {
  it("stops the fires while paused, and resumes one interval from the resume", async () => {
    const fx = await daemon();
    const schedule = await fx.added({ trigger: EVERY_MINUTE });
    const paused = await fx.post(`/schedules/${schedule.id}/pause`);
    expect(paused.status).toBe(200);
    expect(fx.daemon.ledger.schedules.get(schedule.id)?.nextRunAt).toBeNull();
    expect(fx.clock.pending()).toBe(0);
    await fx.clock.advance(5 * MINUTE);
    expect(fx.runs()).toHaveLength(0);

    await fx.post(`/schedules/${schedule.id}/resume`);
    expect(fx.daemon.ledger.schedules.get(schedule.id)?.nextRunAt).toBe(at(6 * MINUTE));
    await fx.clock.advance(MINUTE);
    expect(fx.runs()).toHaveLength(1);
    await fx.settled(fx.runs()[0]?.id ?? "", "done");
  });

  it("stops the fires once removed, and the row is gone", async () => {
    const fx = await daemon();
    const schedule = await fx.added({ trigger: EVERY_MINUTE });
    const removed = await fx.post(`/schedules/${schedule.id}`, "DELETE");
    expect(removed.status).toBe(200);
    expect(fx.daemon.ledger.schedules.get(schedule.id)).toBeNull();
    expect(fx.clock.pending()).toBe(0);
    await fx.clock.advance(3 * MINUTE);
    expect(fx.runs()).toHaveLength(0);
  });
});

describe("the timer", () => {
  it("is armed for at most an hour, and re-armed when nothing is due", async () => {
    const fx = await daemon();
    // 18:00 UTC is six hours after the start in any zone.
    const daily = {
      kind: "daily",
      time: localTime(6),
      weekdays: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
    };
    await fx.added({ trigger: daily });
    await fx.clock.advance(2 * MAX_ARM_MS);
    expect(fx.runs()).toHaveLength(0);
    expect(fx.events("schedule.fired")).toHaveLength(0);
    expect(fx.clock.pending()).toBe(1);
  });

  it("is cleared by the app's close, and nothing fires after it", async () => {
    const own = await createScheduleDaemon();
    await own.added({ trigger: EVERY_MINUTE });
    await own.close();
    expect(own.clock.pending()).toBe(0);
    await own.clock.advance(5 * MINUTE);
  });
});

/** `HH:MM` in the process's zone, `hours` after the start. */
function localTime(hours: number): string {
  const when = new Date(START.getTime() + hours * 60 * MINUTE);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(when.getHours())}:${pad(when.getMinutes())}`;
}
