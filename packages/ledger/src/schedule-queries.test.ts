import type { Repo, Schedule, Task } from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Ledger, openLedger } from "./ledger.js";

const repo: Repo = {
  id: "r7k2m4pqrs",
  path: "/Users/dev/code/agnostic",
  kind: "git",
  name: "agnostic",
  addedAt: "2026-12-10T11:00:00.000Z",
  status: "active",
};

const run: Task = {
  id: "b5ta2wxyzq",
  repoId: repo.id,
  title: "daily",
  prompt: "Run as instructed.",
  profileId: "claude-code:default:native",
  worktreePath: null,
  branch: null,
  status: "queued",
  origin: "bot",
  baseCommit: null,
  compareId: null,
  bot: "daily",
  startedBy: null,
  createdAt: "2026-12-10T12:00:00.000Z",
  updatedAt: "2026-12-10T12:00:00.000Z",
};

const daily: Schedule = {
  id: "s4c8h2wxyz",
  bot: "daily",
  trigger: { kind: "daily", time: "08:30", weekdays: ["mon", "tue"] },
  enabled: true,
  catchUp: true,
  repoId: null,
  prompt: null,
  lastRunAt: null,
  lastTaskId: null,
  nextRunAt: "2026-12-14T08:30:00.000Z",
  createdAt: "2026-12-10T12:00:00.000Z",
  updatedAt: "2026-12-10T12:00:00.000Z",
};

const hourly: Schedule = {
  ...daily,
  id: "s5e8v2wxyz",
  bot: "lead",
  trigger: { kind: "every", everyMs: 3_600_000 },
  catchUp: false,
  repoId: repo.id,
  prompt: "Check the open issues.",
  nextRunAt: "2026-12-10T13:00:00.000Z",
  createdAt: "2026-12-10T12:01:00.000Z",
};

const AT = "2026-12-10T13:00:00.000Z";
const NEXT = "2026-12-10T14:00:00.000Z";
const STAMP = "2026-12-10T13:30:00.000Z";

let ledger: Ledger;

beforeEach(() => {
  ledger = openLedger(":memory:");
  ledger.repos.insert(repo);
  ledger.tasks.insert(run);
});

afterEach(() => {
  ledger.close();
});

/** The events after the fixture's own repo.registered and task.created. */
function scheduleEvents() {
  return ledger.events.after(0).filter((event) => event.kind.startsWith("schedule."));
}

describe("schedules.insert", () => {
  it("round-trips through get and list, the trigger parsed back", () => {
    expect(ledger.schedules.insert(daily)).toEqual(daily);
    ledger.schedules.insert(hourly);
    expect(ledger.schedules.get(daily.id)).toEqual(daily);
    expect(ledger.schedules.get(hourly.id)).toEqual(hourly);
    expect(ledger.schedules.get("z9z9z9z9z9")).toBeNull();
    expect(ledger.schedules.list()).toEqual([daily, hourly]);
  });

  it("appends one schedule.created carrying the row, scoped to its repo", () => {
    ledger.schedules.insert(daily);
    ledger.schedules.insert(hourly);
    const [first, second, ...rest] = scheduleEvents();
    expect(rest).toEqual([]);
    expect(first).toMatchObject({ kind: "schedule.created", ts: daily.createdAt });
    expect(first?.payload).toEqual({ schedule: daily });
    expect(first?.repoId).toBeUndefined();
    expect(second).toMatchObject({ kind: "schedule.created", repoId: repo.id });
  });

  it("refuses a repo no row has as repo-not-found, and writes no event", () => {
    expect(() => ledger.schedules.insert({ ...hourly, repoId: "nnnnnnnnnn" })).toThrowError(
      expect.objectContaining({ code: "repo-not-found" }),
    );
    expect(scheduleEvents()).toEqual([]);
  });
});

describe("schedules.list", () => {
  it("filters by bot and by enabled", () => {
    ledger.schedules.insert(daily);
    ledger.schedules.insert(hourly);
    ledger.schedules.setEnabled(hourly.id, false, null, STAMP);
    expect(ledger.schedules.list({ bot: "daily" }).map((row) => row.id)).toEqual([daily.id]);
    expect(ledger.schedules.list({ enabled: true }).map((row) => row.id)).toEqual([daily.id]);
    expect(ledger.schedules.list({ enabled: false }).map((row) => row.id)).toEqual([hourly.id]);
    expect(ledger.schedules.list({ bot: "daily", enabled: false })).toEqual([]);
  });
});

describe("schedules.setEnabled", () => {
  it("pauses and resumes with one event each, carrying the new row", () => {
    ledger.schedules.insert(hourly);
    const paused = ledger.schedules.setEnabled(hourly.id, false, null, STAMP);
    expect(paused).toMatchObject({ enabled: false, nextRunAt: null, updatedAt: STAMP });
    const resumed = ledger.schedules.setEnabled(hourly.id, true, NEXT, STAMP);
    expect(resumed).toMatchObject({ enabled: true, nextRunAt: NEXT });
    expect(ledger.schedules.get(hourly.id)).toEqual(resumed);
    const kinds = scheduleEvents().map((event) => [event.kind, event.payload]);
    expect(kinds).toEqual([
      ["schedule.created", { schedule: hourly }],
      ["schedule.paused", { schedule: paused }],
      ["schedule.resumed", { schedule: resumed }],
    ]);
    expect(
      scheduleEvents()
        .map((event) => event.ts)
        .slice(1),
    ).toEqual([STAMP, STAMP]);
  });

  it("writes no row and no event when the state does not change", () => {
    ledger.schedules.insert(hourly);
    expect(ledger.schedules.setEnabled(hourly.id, true, NEXT, STAMP)).toEqual(hourly);
    expect(ledger.schedules.get(hourly.id)).toEqual(hourly);
    expect(scheduleEvents()).toHaveLength(1);
  });
});

describe("schedules.setNextRun", () => {
  it("moves nextRunAt with no event", () => {
    ledger.schedules.insert(hourly);
    expect(ledger.schedules.setNextRun(hourly.id, NEXT, STAMP)).toMatchObject({
      nextRunAt: NEXT,
      updatedAt: STAMP,
    });
    expect(ledger.schedules.get(hourly.id)?.nextRunAt).toBe(NEXT);
    expect(scheduleEvents()).toHaveLength(1);
  });
});

describe("schedules.recordFired", () => {
  it("sets the last run, moves the next one, and sets the event's taskId to the run", () => {
    ledger.schedules.insert(hourly);
    const fired = ledger.schedules.recordFired(hourly.id, {
      taskId: run.id,
      at: AT,
      via: "timer",
      nextRunAt: NEXT,
    });
    expect(fired).toMatchObject({
      lastRunAt: AT,
      lastTaskId: run.id,
      nextRunAt: NEXT,
      updatedAt: AT,
    });
    expect(ledger.schedules.get(hourly.id)).toEqual(fired);
    const event = scheduleEvents().at(-1);
    expect(event).toMatchObject({
      kind: "schedule.fired",
      ts: AT,
      taskId: run.id,
      repoId: repo.id,
    });
    expect(event?.payload).toEqual({ scheduleId: hourly.id, bot: "lead", via: "timer" });
  });

  it("goes with its task: deleting the run nulls lastTaskId and deletes the fired event", () => {
    ledger.schedules.insert(hourly);
    ledger.schedules.recordFired(hourly.id, {
      taskId: run.id,
      at: AT,
      via: "run-now",
      nextRunAt: NEXT,
    });
    ledger.tasks.delete(run.id, { removedWorktree: false });
    expect(ledger.schedules.get(hourly.id)).toMatchObject({ lastTaskId: null, lastRunAt: AT });
    expect(scheduleEvents().map((event) => event.kind)).toEqual(["schedule.created"]);
  });

  it("refuses a task no row has as task-not-found", () => {
    ledger.schedules.insert(hourly);
    expect(() =>
      ledger.schedules.recordFired(hourly.id, {
        taskId: "nnnnnnnnnn",
        at: AT,
        via: "timer",
        nextRunAt: NEXT,
      }),
    ).toThrowError(expect.objectContaining({ code: "task-not-found" }));
    expect(ledger.schedules.get(hourly.id)).toEqual(hourly);
  });
});

describe("schedules.recordSkipped and recordMissed", () => {
  it("advances nextRunAt and appends the skip with its reason, code and open run", () => {
    ledger.schedules.insert(daily);
    const skipped = ledger.schedules.recordSkipped(daily.id, {
      reason: "run-open",
      code: null,
      message: "a run of daily is open",
      taskId: run.id,
      at: AT,
      nextRunAt: NEXT,
    });
    expect(skipped).toMatchObject({ nextRunAt: NEXT, lastRunAt: null, lastTaskId: null });
    const event = scheduleEvents().at(-1);
    expect(event).toMatchObject({ kind: "schedule.skipped", ts: AT });
    expect(event?.taskId).toBeUndefined();
    expect(event?.payload).toEqual({
      scheduleId: daily.id,
      bot: "daily",
      reason: "run-open",
      code: null,
      message: "a run of daily is open",
      taskId: run.id,
    });
  });

  it("appends a missed event with the slot it was due at", () => {
    ledger.schedules.insert(daily);
    const missed = ledger.schedules.recordMissed(daily.id, {
      dueAt: daily.nextRunAt ?? AT,
      caughtUp: false,
      at: AT,
      nextRunAt: NEXT,
    });
    expect(missed.nextRunAt).toBe(NEXT);
    const event = scheduleEvents().at(-1);
    expect(event).toMatchObject({ kind: "schedule.missed", ts: AT });
    expect(event?.payload).toEqual({
      scheduleId: daily.id,
      bot: "daily",
      dueAt: daily.nextRunAt,
      caughtUp: false,
    });
  });
});

describe("schedules.remove", () => {
  it("deletes the row and appends schedule.removed carrying it", () => {
    ledger.schedules.insert(daily);
    expect(ledger.schedules.remove(daily.id, STAMP)).toEqual(daily);
    expect(ledger.schedules.get(daily.id)).toBeNull();
    const event = scheduleEvents().at(-1);
    expect(event).toMatchObject({
      kind: "schedule.removed",
      ts: STAMP,
      payload: { schedule: daily },
    });
  });

  it("answers schedule-not-found for an id no row has, from every write", () => {
    const missing = expect.objectContaining({ code: "schedule-not-found" });
    expect(() => ledger.schedules.remove("z9z9z9z9z9", STAMP)).toThrowError(missing);
    expect(() => ledger.schedules.setEnabled("z9z9z9z9z9", false, null, STAMP)).toThrowError(
      missing,
    );
    expect(() => ledger.schedules.setNextRun("z9z9z9z9z9", NEXT, STAMP)).toThrowError(missing);
    expect(() =>
      ledger.schedules.recordMissed("z9z9z9z9z9", {
        dueAt: AT,
        caughtUp: false,
        at: AT,
        nextRunAt: null,
      }),
    ).toThrowError(missing);
    expect(scheduleEvents()).toEqual([]);
  });
});
