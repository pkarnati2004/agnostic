import type { Repo, Schedule, SkipReason } from "@agnostic/core";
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
const home: Repo = { ...repo, id: "h8k2m4pqrs", path: "/Users/dev/.agnostic/home", kind: "home" };

const base: Schedule = {
  id: "s4c8h2wxyz",
  bot: "daily",
  trigger: { kind: "every", everyMs: 3_600_000 },
  enabled: true,
  catchUp: false,
  repoId: null,
  prompt: null,
  lastRunAt: null,
  lastTaskId: null,
  nextRunAt: "2026-12-10T13:00:00.000Z",
  createdAt: "2026-12-10T12:00:00.000Z",
  updatedAt: "2026-12-10T12:00:00.000Z",
};
const AT = "2026-12-10T13:00:00.000Z";
const NEXT = "2026-12-10T14:00:00.000Z";
const STAMP = "2026-12-10T13:30:00.000Z";

let ledger: Ledger;

beforeEach(() => {
  ledger = openLedger(":memory:");
  ledger.repos.insert(repo);
  ledger.repos.insert(home);
});

afterEach(() => {
  ledger.close();
});

function scheduleEvents() {
  return ledger.events.after(0).filter((event) => event.kind.startsWith("schedule."));
}

describe("schedules.list ordering and filters", () => {
  it("orders by created_at, then id, whatever the insert order", () => {
    const later = { ...base, id: "s3a2b3wxyz", createdAt: "2026-12-10T12:05:00.000Z" };
    const tieHigh = { ...base, id: "s9z9z9wxyz" };
    const tieLow = { ...base, id: "s2a2a2wxyz" };
    for (const row of [later, tieHigh, tieLow]) {
      ledger.schedules.insert(row);
    }
    expect(ledger.schedules.list().map((row) => row.id)).toEqual([tieLow.id, tieHigh.id, later.id]);
  });

  it("returns an empty array for a bot with no schedule, and for an empty table", () => {
    expect(ledger.schedules.list()).toEqual([]);
    ledger.schedules.insert(base);
    expect(ledger.schedules.list({ bot: "ghost" })).toEqual([]);
  });
});

describe("schedules.insert edges", () => {
  it("refuses a second insert with the same id and writes one event only", () => {
    ledger.schedules.insert(base);
    expect(() => ledger.schedules.insert(base)).toThrowError();
    expect(ledger.schedules.list()).toEqual([base]);
    expect(scheduleEvents()).toHaveLength(1);
  });

  it("stores no last task even when a full Schedule carries one", () => {
    const row = { ...base, lastRunAt: STAMP, lastTaskId: "nnnnnnnnnn" };
    expect(ledger.schedules.insert(row)).toEqual(base);
    expect(ledger.schedules.get(base.id)).toMatchObject({ lastRunAt: null, lastTaskId: null });
  });

  it("allows a home repo at the ledger level and scopes the event to it", () => {
    const row = { ...base, repoId: home.id };
    expect(ledger.schedules.insert(row)).toEqual(row);
    expect(scheduleEvents().at(-1)).toMatchObject({ repoId: home.id });
  });

  it("writes an event with no repo when the schedule has none", () => {
    ledger.schedules.insert(base);
    expect(scheduleEvents().at(-1)?.repoId).toBeUndefined();
  });
});

describe("schedules.recordSkipped for each reason", () => {
  const cases: [SkipReason, string | null][] = [
    ["run-open", null],
    ["bot-missing", "bot-not-found"],
    ["bot-invalid", "bot-invalid"],
    ["refused", "memory-folder-missing"],
  ];

  it.each(cases)("records %s with its code and moves nextRunAt", (reason, code) => {
    ledger.schedules.insert(base);
    const row = ledger.schedules.recordSkipped(base.id, {
      reason,
      code,
      message: "skipped",
      taskId: null,
      at: AT,
      nextRunAt: NEXT,
    });
    expect(row).toMatchObject({ nextRunAt: NEXT, updatedAt: AT, lastRunAt: null });
    const event = scheduleEvents().at(-1);
    expect(event).toMatchObject({ kind: "schedule.skipped", ts: AT });
    expect(event?.payload).toMatchObject({ scheduleId: base.id, reason, code, taskId: null });
  });

  it("carries the repo on the event when the schedule has one", () => {
    ledger.schedules.insert({ ...base, repoId: repo.id });
    ledger.schedules.recordSkipped(base.id, {
      reason: "refused",
      code: null,
      message: "m",
      taskId: null,
      at: AT,
      nextRunAt: null,
    });
    expect(scheduleEvents().at(-1)).toMatchObject({ repoId: repo.id });
  });
});

describe("schedules.recordMissed then setNextRun", () => {
  it("setNextRun moves the row after a missed event and adds no event", () => {
    ledger.schedules.insert(base);
    ledger.schedules.recordMissed(base.id, { dueAt: AT, caughtUp: true, at: AT, nextRunAt: NEXT });
    const events = scheduleEvents().length;
    const later = "2026-12-10T15:00:00.000Z";
    expect(ledger.schedules.setNextRun(base.id, later, STAMP).nextRunAt).toBe(later);
    expect(ledger.schedules.get(base.id)?.nextRunAt).toBe(later);
    expect(scheduleEvents()).toHaveLength(events);
  });

  it("setNextRun to the same value changes nothing", () => {
    ledger.schedules.insert(base);
    const before = ledger.schedules.get(base.id);
    expect(ledger.schedules.setNextRun(base.id, base.nextRunAt, STAMP)).toEqual(before);
  });
});

describe("schedules.remove then get", () => {
  it("makes get answer null, and schedule.removed is the last event for it", () => {
    ledger.schedules.insert(base);
    ledger.schedules.setEnabled(base.id, false, null, STAMP);
    ledger.schedules.remove(base.id, STAMP);
    expect(ledger.schedules.get(base.id)).toBeNull();
    const events = scheduleEvents();
    expect(events.at(-1)?.kind).toBe("schedule.removed");
    expect(events.map((event) => event.kind)).toEqual([
      "schedule.created",
      "schedule.paused",
      "schedule.removed",
    ]);
  });

  it("answers schedule-not-found when removed twice", () => {
    ledger.schedules.insert(base);
    ledger.schedules.remove(base.id, STAMP);
    expect(() => ledger.schedules.remove(base.id, STAMP)).toThrowError(
      expect.objectContaining({ code: "schedule-not-found" }),
    );
  });
});
