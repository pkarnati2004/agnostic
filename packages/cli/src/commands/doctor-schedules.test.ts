// A zone that is not UTC, so the next time printed is the local one and not the wire's instant.
// The zone is read when a time is formatted, not at import, so the hoisted imports below do
// not need to run after this line.
const zone = process.env.TZ;
process.env.TZ = "America/New_York";

import type { ScheduleRow } from "@agnostic/core";
import { afterAll, describe, expect, it } from "vitest";
import { createTestContext } from "../test-context.js";
import { doctorCommand } from "./doctor.js";
import { doctorResponse, harnessReport } from "./doctor-fixture.js";

afterAll(() => {
  if (zone === undefined) {
    delete process.env.TZ;
  } else {
    process.env.TZ = zone;
  }
});

function row(over: Partial<ScheduleRow> = {}): ScheduleRow {
  return {
    id: "s4k8m2pqrs",
    bot: "daily",
    trigger: { kind: "every", everyMs: 3_600_000 },
    enabled: true,
    catchUp: false,
    repoId: null,
    prompt: null,
    lastRunAt: null,
    lastTaskId: null,
    nextRunAt: "2026-12-10T14:00:00.000Z",
    createdAt: "2026-12-10T10:00:00.000Z",
    updatedAt: "2026-12-10T10:00:00.000Z",
    problem: null,
    ...over,
  };
}

async function doctor(schedules: ScheduleRow[], json = false): Promise<string[]> {
  const response = doctorResponse({ harnesses: [harnessReport({})], schedules });
  const cli = createTestContext({ client: { doctor: () => Promise.resolve(response) } });
  cli.ctx.json = json;
  await doctorCommand(cli.ctx).parseAsync([], { from: "user" });
  return cli.out;
}

async function scheduleLines(schedules: ScheduleRow[]): Promise<string[]> {
  return (await doctor(schedules)).filter((line) => line.startsWith("schedule:"));
}

describe("the schedule lines of agn doctor", () => {
  it("prints a time schedule's next fire in local time, right after the unattended line", async () => {
    const out = await doctor([row()]);
    const unattended = out.findIndex((line) => line.startsWith("unattended runs:"));
    expect(out[unattended + 1]).toBe("schedule: s4k8m2pqrs daily every 1h next 2026-12-10 09:00");
  });

  it("names a daily schedule's weekdays", async () => {
    const daily = row({ trigger: { kind: "daily", time: "08:30", weekdays: ["mon", "tue"] } });
    expect(await scheduleLines([daily])).toEqual([
      "schedule: s4k8m2pqrs daily daily 08:30 mon,tue next 2026-12-10 09:00",
    ]);
  });

  it("says paused for a paused schedule, with no time", async () => {
    expect(await scheduleLines([row({ enabled: false, nextRunAt: null })])).toEqual([
      "schedule: s4k8m2pqrs daily every 1h paused",
    ]);
  });

  it("says on change for a watch, which has no next time", async () => {
    const watch = row({
      trigger: { kind: "watch", path: "/work/inbox", quietMs: 30_000, gapMs: 300_000 },
      nextRunAt: null,
    });
    expect(await scheduleLines([watch])).toEqual([
      "schedule: s4k8m2pqrs daily watch /work/inbox on change",
    ]);
  });

  it("says paused, not on change, for a paused watch", async () => {
    const watch = row({
      trigger: { kind: "watch", path: "/work/inbox", quietMs: 30_000, gapMs: 300_000 },
      enabled: false,
      nextRunAt: null,
    });
    expect(await scheduleLines([watch])).toEqual([
      "schedule: s4k8m2pqrs daily watch /work/inbox paused",
    ]);
  });

  it("prints next - for an enabled time schedule with no next time", async () => {
    expect(await scheduleLines([row({ nextRunAt: null })])).toEqual([
      "schedule: s4k8m2pqrs daily every 1h next -",
    ]);
  });

  it("carries the schedules in agn doctor --json", async () => {
    const parsed = JSON.parse((await doctor([row()], true)).join("\n")) as {
      schedules: ScheduleRow[];
    };
    expect(parsed.schedules).toEqual([row()]);
  });

  it("prints the problem over the state, paused or not", async () => {
    const rows = [
      row({ problem: "bot missing" }),
      row({ id: "t9p2", enabled: false, nextRunAt: null, problem: "repo removed" }),
    ];
    expect(await scheduleLines(rows)).toEqual([
      "schedule: s4k8m2pqrs daily every 1h problem: bot missing",
      "schedule: t9p2 daily every 1h problem: repo removed",
    ]);
  });

  it("prints no schedule line when there are none", async () => {
    expect(await scheduleLines([])).toEqual([]);
  });
});
