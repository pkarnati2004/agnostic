import type { Trigger } from "@agnostic/core";
import type { Ledger } from "@agnostic/ledger";
import { afterEach, describe, expect, it } from "vitest";
import { LATE_FIRE_MS } from "./scheduler.js";
import { waitFor } from "./test-daemon.js";
import { createScheduleDaemon, MINUTE, type ScheduleFixture, START } from "./test-schedule.js";

// What the scheduler does at start with rows whose slot came while the daemon was down (pick 6).
const ID = "sch3dw2mqk";
const HOUR = 60 * MINUTE;
const EVERY_DAY: Trigger = {
  kind: "daily",
  time: "08:30",
  weekdays: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
};

let fx: ScheduleFixture;

afterEach(() => fx.close());

const at = (ms: number) => new Date(START.getTime() + ms).toISOString();

/** A daemon whose ledger holds one schedule due `lateMs` before the start. */
async function startedWith(trigger: Trigger, lateMs: number, catchUp = false) {
  const seed = (ledger: Ledger) => {
    ledger.schedules.insert({
      id: ID,
      bot: "daily",
      trigger,
      enabled: true,
      catchUp,
      repoId: null,
      prompt: null,
      nextRunAt: at(-lateMs),
      createdAt: at(-24 * HOUR),
      updatedAt: at(-24 * HOUR),
    });
  };
  fx = await createScheduleDaemon({ seed });
  await fx.armed();
  return fx;
}

describe("a schedule due while the daemon was down", () => {
  it("is missed past an hour, with no run, and moves to its next slot", async () => {
    await startedWith(EVERY_DAY, 3 * HOUR);
    const [missed] = fx.events("schedule.missed");
    expect(missed?.payload).toEqual({
      scheduleId: ID,
      bot: "daily",
      dueAt: at(-3 * HOUR),
      caughtUp: false,
    });
    expect(missed?.ts).toBe(at(0));
    expect(fx.runs()).toHaveLength(0);
    const next = fx.daemon.ledger.schedules.get(ID)?.nextRunAt ?? "";
    expect(Date.parse(next)).toBeGreaterThan(START.getTime());
  });

  it("runs once as a catch-up when the daily schedule asks for it", async () => {
    await startedWith(EVERY_DAY, 3 * HOUR, true);
    await waitFor("the catch-up run", () => fx.events("schedule.fired").length === 1);
    expect(fx.events("schedule.missed")[0]?.payload.caughtUp).toBe(true);
    expect(fx.events("schedule.fired")[0]?.payload.via).toBe("catch-up");
    expect(fx.runs()).toHaveLength(1);
    await fx.settled(fx.runs()[0]?.id ?? "", "done");
  });

  it("fires late, as a timer fire, within the hour", async () => {
    await startedWith(EVERY_DAY, 10 * MINUTE);
    expect(fx.events("schedule.missed")).toHaveLength(0);
    expect(fx.events("schedule.fired")[0]?.payload.via).toBe("timer");
    await fx.settled(fx.runs()[0]?.id ?? "", "done");
  });

  it("still fires at exactly an hour late, and is missed a minute past it", async () => {
    await startedWith({ kind: "every", everyMs: 30 * MINUTE }, LATE_FIRE_MS);
    expect(fx.events("schedule.fired")).toHaveLength(1);
    await fx.settled(fx.runs()[0]?.id ?? "", "done");
    await fx.close();
    await startedWith({ kind: "every", everyMs: 30 * MINUTE }, LATE_FIRE_MS + MINUTE);
    expect(fx.events("schedule.fired")).toHaveLength(0);
    expect(fx.events("schedule.missed")).toHaveLength(1);
  });

  it("re-anchors an every schedule to one interval from now", async () => {
    await startedWith({ kind: "every", everyMs: 30 * MINUTE }, 3 * HOUR);
    expect(fx.events("schedule.missed")[0]?.payload.caughtUp).toBe(false);
    expect(fx.runs()).toHaveLength(0);
    expect(fx.daemon.ledger.schedules.get(ID)?.nextRunAt).toBe(at(30 * MINUTE));
  });
});
