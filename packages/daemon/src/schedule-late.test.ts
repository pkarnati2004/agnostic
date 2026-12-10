import { afterEach, describe, expect, it } from "vitest";
import { LATE_FIRE_MS, MAX_ARM_MS } from "./scheduler.js";
import {
  createScheduleDaemon,
  EVERY_MINUTE,
  MINUTE,
  type ScheduleFixture,
  START,
} from "./test-schedule.js";

let fx: ScheduleFixture;

afterEach(() => fx.close());

const at = (ms: number) => new Date(START.getTime() + ms).toISOString();
const WEEK = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

/** A daily six hours out that is armed for the first hour only. */
function sixHoursOut() {
  const when = new Date(START.getTime() + 6 * 60 * MINUTE);
  const pad = (n: number) => String(n).padStart(2, "0");
  const time = `${pad(when.getHours())}:${pad(when.getMinutes())}`;
  return { kind: "daily", time, weekdays: WEEK };
}

/** The kinds of the schedule events so far, in the order the ledger wrote them. */
function kinds(fx: ScheduleFixture): string[] {
  return fx.daemon.ledger.events
    .after(0, 10_000)
    .map((event) => event.kind)
    .filter((kind) => kind.startsWith("schedule."));
}

describe("a slot more than an hour late", () => {
  it("is one missed event with no run for an every, and the next slot counts from now", async () => {
    fx = await createScheduleDaemon();
    const schedule = await fx.added({ trigger: EVERY_MINUTE });
    fx.daemon.ledger.schedules.setNextRun(schedule.id, at(-2 * 60 * MINUTE), at(0));
    await fx.clock.advance(MINUTE);
    expect(fx.runs()).toHaveLength(0);
    const [missed] = fx.events("schedule.missed");
    expect(missed?.payload).toMatchObject({ scheduleId: schedule.id, caughtUp: false });
    expect(missed?.payload.dueAt).toBe(at(-2 * 60 * MINUTE));
    expect(fx.daemon.ledger.schedules.get(schedule.id)?.nextRunAt).toBe(at(2 * MINUTE));
    expect(kinds(fx)).toEqual(["schedule.created", "schedule.missed"]);
  });

  it("fires once more for a daily with catchUp, as a catch-up", async () => {
    fx = await createScheduleDaemon();
    const schedule = await fx.added({ trigger: sixHoursOut(), catchUp: true });
    fx.daemon.ledger.schedules.setNextRun(schedule.id, at(-2 * 60 * MINUTE), at(0));
    await fx.clock.advance(MAX_ARM_MS);
    expect(fx.runs()).toHaveLength(1);
    expect(fx.events("schedule.missed")[0]?.payload.caughtUp).toBe(true);
    expect(fx.events("schedule.fired")[0]?.payload.via).toBe("catch-up");
    expect(kinds(fx)).toEqual(["schedule.created", "schedule.missed", "schedule.fired"]);
    await fx.settled(fx.runs()[0]?.id ?? "", "done");
  });

  it("is missed then skipped when the catch-up finds a run open", async () => {
    fx = await createScheduleDaemon({ env: { BOT_SLEEP: "30" } });
    const schedule = await fx.added({ trigger: sixHoursOut(), catchUp: true });
    const open = await fx.started("daily");
    fx.daemon.ledger.schedules.setNextRun(schedule.id, at(-2 * 60 * MINUTE), at(0));
    await fx.clock.advance(MAX_ARM_MS);
    expect(kinds(fx)).toEqual(["schedule.created", "schedule.missed", "schedule.skipped"]);
    expect(fx.events("schedule.skipped")[0]?.payload).toMatchObject({
      reason: "run-open",
      taskId: open.id,
    });
    expect(fx.runs()).toHaveLength(1);
    await fx.post(`/tasks/${open.id}/stop`);
    await fx.settled(open.id, "stopped");
  });

  it("is still a late fire, not a miss, at exactly an hour", async () => {
    fx = await createScheduleDaemon();
    const schedule = await fx.added({ trigger: EVERY_MINUTE });
    fx.daemon.ledger.schedules.setNextRun(schedule.id, at(MINUTE - LATE_FIRE_MS), at(0));
    await fx.clock.advance(MINUTE);
    expect(fx.events("schedule.missed")).toHaveLength(0);
    expect(fx.runs()).toHaveLength(1);
    await fx.settled(fx.runs()[0]?.id ?? "", "done");
  });
});

describe("run-now refused by the bot's limit", () => {
  it("records no event and leaves the row as it was", async () => {
    fx = await createScheduleDaemon({
      env: { BOT_SLEEP: "30" },
      bots: { daily: "---\nprofile: claude-code\nmaxRunning: 1\n---\nRead the inbox.\n" },
    });
    const schedule = await fx.added({ trigger: EVERY_MINUTE });
    const first = await fx.started("daily");
    const refused = await fx.post(`/schedules/${schedule.id}/run`);
    expect(refused.status).toBe(409);
    expect(kinds(fx)).toEqual(["schedule.created"]);
    expect(fx.daemon.ledger.schedules.get(schedule.id)).toMatchObject({
      lastTaskId: null,
      lastRunAt: null,
      nextRunAt: at(MINUTE),
    });
    await fx.post(`/tasks/${first.id}/stop`);
    await fx.settled(first.id, "stopped");
  });
});
