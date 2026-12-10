import type { RunScheduleResponse } from "@agnostic/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createScheduleDaemon,
  EVERY_MINUTE,
  MINUTE,
  type ScheduleFixture,
  START,
} from "./test-schedule.js";

// A write to a schedule that lands while one of its fires is still awaiting the run's start.
let fx: ScheduleFixture;

afterEach(() => fx.close());

const at = (ms: number) => new Date(START.getTime() + ms).toISOString();

/**
 * Runs `land` right after the next run's row is inserted, while its start still awaits the disk.
 * Answers the landed request, for the test to await.
 */
function onInsert(land: () => Promise<Response>): () => Promise<Response | null> {
  let landed: Promise<Response> | null = null;
  const tasks = fx.daemon.ledger.tasks;
  const insert = tasks.insert.bind(tasks);
  vi.spyOn(tasks, "insert").mockImplementationOnce((row) => {
    const task = insert(row);
    // After the insert's transaction returns, at the run's first await.
    landed = Promise.resolve().then(land);
    return task;
  });
  return async () => landed;
}

async function stopAll(): Promise<void> {
  for (const run of fx.runs()) {
    await fx.post(`/tasks/${run.id}/stop`);
    await fx.settled(run.id);
  }
}

describe("a pause while a fire is in flight", () => {
  it("leaves the row paused with no next slot, and the fire still recorded", async () => {
    fx = await createScheduleDaemon({ env: { BOT_SLEEP: "30" } });
    const schedule = await fx.added({ trigger: EVERY_MINUTE });
    const pause = onInsert(() => fx.post(`/schedules/${schedule.id}/pause`));
    await fx.clock.advance(MINUTE);
    expect((await pause())?.status).toBe(200);
    expect(fx.daemon.ledger.schedules.get(schedule.id)).toMatchObject({
      enabled: false,
      nextRunAt: null,
    });
    expect(fx.events("schedule.fired")).toHaveLength(1);
    expect(fx.clock.pending()).toBe(0);
    await stopAll();
  });
});

describe("a remove while a fire is in flight", () => {
  it("writes nothing back and logs one line", async () => {
    fx = await createScheduleDaemon({ env: { BOT_SLEEP: "30" } });
    const schedule = await fx.added({ trigger: EVERY_MINUTE });
    const remove = onInsert(() => fx.post(`/schedules/${schedule.id}`, "DELETE"));
    await fx.clock.advance(MINUTE);
    expect((await remove())?.status).toBe(200);
    expect(fx.daemon.ledger.schedules.get(schedule.id)).toBeNull();
    expect(fx.events("schedule.fired")).toHaveLength(0);
    expect(await fx.daemon.readLog()).toContain(`schedule ${schedule.id} removed during its run`);
    await stopAll();
  });
});

describe("run-now with a timer fire landing during its awaits", () => {
  it("does not write the old slot back over the timer's new one", async () => {
    fx = await createScheduleDaemon({ env: { BOT_SLEEP: "30" } });
    const schedule = await fx.added({ trigger: EVERY_MINUTE });
    let tick: Promise<void> = Promise.resolve();
    onInsert(async () => {
      tick = fx.clock.advance(MINUTE);
      return new Response(null);
    });
    const running = await fx.post(`/schedules/${schedule.id}/run`);
    await tick;
    expect(fx.events("schedule.skipped")).toHaveLength(1);
    const body = (await running.json()) as RunScheduleResponse;
    expect(body.schedule.nextRunAt).toBe(at(2 * MINUTE));
    expect(fx.daemon.ledger.schedules.get(schedule.id)?.nextRunAt).toBe(at(2 * MINUTE));
    await stopAll();
  });

  it("answers with the row as last read when the schedule is removed during its run", async () => {
    fx = await createScheduleDaemon({ env: { BOT_SLEEP: "30" } });
    const schedule = await fx.added({ trigger: EVERY_MINUTE });
    const remove = onInsert(() => fx.post(`/schedules/${schedule.id}`, "DELETE"));
    const response = await fx.post(`/schedules/${schedule.id}/run`);
    expect((await remove())?.status).toBe(200);
    expect(response.status).toBe(201);
    const body = (await response.json()) as RunScheduleResponse;
    expect(body.schedule.id).toBe(schedule.id);
    expect(body.task.id).toBe(fx.runs()[0]?.id);
    expect(fx.events("schedule.fired")).toHaveLength(0);
    await stopAll();
  });
});

describe("a timer fire and a manual run in the same tick", () => {
  it("make one schedule-side run at most, and a run-open skip when the manual run won", async () => {
    fx = await createScheduleDaemon({
      env: { BOT_SLEEP: "30" },
      bots: { daily: "---\nprofile: claude-code\nmaxRunning: 2\n---\nRead the inbox.\n" },
    });
    await fx.added({ trigger: EVERY_MINUTE });
    const [manual] = await Promise.all([fx.started("daily"), fx.clock.advance(MINUTE)]);
    const fired = fx.events("schedule.fired");
    const skipped = fx.events("schedule.skipped");
    expect(fired.length + skipped.length).toBe(1);
    if (skipped[0] !== undefined) {
      expect(skipped[0].payload).toMatchObject({ reason: "run-open", taskId: manual.id });
      expect(fx.runs()).toHaveLength(1);
    } else {
      // The fire inserted first; the manual run obeys maxRunning only, so it starts beside it.
      const created = fx.events("task.created").map((event) => event.taskId);
      expect(created).toEqual([fired[0]?.taskId, manual.id]);
    }
    await stopAll();
  });
});
