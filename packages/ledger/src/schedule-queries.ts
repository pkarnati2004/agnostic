import type { EventInput, EventKind, FireVia, Schedule, SkipReason } from "@agnostic/core";
import type { Database } from "better-sqlite3";
import { LedgerError, writeFailure } from "./error.js";
import type { EventQueries } from "./event-queries.js";
import {
  filterSql,
  INSERT_SCHEDULE,
  insertValues,
  type ScheduleTableRow,
  toSchedule,
} from "./schedule-row.js";

export type ScheduleFilter = { bot?: string; enabled?: boolean };

export type FiredInput = { taskId: string; at: string; via: FireVia; nextRunAt: string | null };

export type SkippedInput = {
  reason: SkipReason;
  code: string | null;
  message: string;
  /** The open run a `run-open` skip names; null for every other reason. */
  taskId: string | null;
  at: string;
  nextRunAt: string | null;
};

export type MissedInput = {
  dueAt: string;
  caughtUp: boolean;
  at: string;
  nextRunAt: string | null;
};

/** A new schedule has never run, so `insert` takes no last run or last task. */
export type NewSchedule = Omit<Schedule, "lastRunAt" | "lastTaskId">;

/** Every write is one transaction with the event that reports it; `at` stamps both. */
export type ScheduleQueries = {
  insert(schedule: NewSchedule): Schedule;
  /** `schedule.paused` or `schedule.resumed`; a call that changes nothing writes nothing. */
  setEnabled(id: string, enabled: boolean, nextRunAt: string | null, at: string): Schedule;
  /** No event: the scheduler re-anchors a row at start and after a skip. */
  setNextRun(id: string, nextRunAt: string | null, at: string): Schedule;
  /** The event's taskId is the run, so deleting that task deletes the event with it. */
  recordFired(id: string, input: FiredInput): Schedule;
  recordSkipped(id: string, input: SkippedInput): Schedule;
  recordMissed(id: string, input: MissedInput): Schedule;
  remove(id: string, at: string): Schedule;
  get(id: string): Schedule | null;
  /** Oldest first. */
  list(filter?: ScheduleFilter): Schedule[];
};

/** What a schedule changes after it is created; the bot, trigger, repo and prompt are fixed. */
type Changes = Partial<
  Pick<Schedule, "enabled" | "lastRunAt" | "lastTaskId" | "nextRunAt" | "updatedAt">
>;

/** The reads and the one UPDATE every write below shares. */
type Store = {
  get(id: string): Schedule | null;
  require(id: string): Schedule;
  save(id: string, changes: Changes): Schedule;
  append<K extends EventKind>(schedule: Schedule, input: Omit<EventInput<K>, "repoId">): void;
};

export function createScheduleQueries(db: Database, events: EventQueries): ScheduleQueries {
  const store = createStore(db, events);
  const insertRow = db.prepare(INSERT_SCHEDULE);
  const deleteRow = db.prepare("DELETE FROM schedules WHERE id = ?");
  return {
    insert: db.transaction((input: NewSchedule): Schedule => {
      const schedule: Schedule = { ...input, lastRunAt: null, lastTaskId: null };
      try {
        insertRow.run(...insertValues(schedule));
      } catch (cause) {
        // last_task_id is null on insert, so repo_id is the only foreign key that can fail.
        throw writeFailure(cause, { "foreign-key": () => repoNotFound(schedule.repoId, cause) });
      }
      store.append(schedule, {
        ts: schedule.createdAt,
        kind: "schedule.created",
        payload: { schedule },
      });
      return schedule;
    }),
    setEnabled: setEnabled(db, store),
    setNextRun: db.transaction((id: string, nextRunAt: string | null, at: string): Schedule => {
      const current = store.require(id);
      if (current.nextRunAt === nextRunAt) {
        return current;
      }
      return store.save(id, { nextRunAt, updatedAt: at });
    }),
    recordFired: recordFired(db, store),
    recordSkipped: recordSkipped(db, store),
    recordMissed: recordMissed(db, store),
    remove: db.transaction((id: string, at: string): Schedule => {
      const schedule = store.require(id);
      deleteRow.run(id);
      store.append(schedule, { ts: at, kind: "schedule.removed", payload: { schedule } });
      return schedule;
    }),
    get: store.get,
    list(filter: ScheduleFilter = {}): Schedule[] {
      const { where, values } = filterSql(filter);
      const sql = `SELECT * FROM schedules${where} ORDER BY created_at, id`;
      return (db.prepare(sql).all(...values) as ScheduleTableRow[]).map(toSchedule);
    },
  };
}

function createStore(db: Database, events: EventQueries): Store {
  const selectById = db.prepare("SELECT * FROM schedules WHERE id = ?");
  const updateRow = db.prepare(
    `UPDATE schedules SET enabled = ?, last_run_at = ?, last_task_id = ?, next_run_at = ?,
       updated_at = ? WHERE id = ?`,
  );
  const get = (id: string): Schedule | null => {
    const row = selectById.get(id) as ScheduleTableRow | undefined;
    return row === undefined ? null : toSchedule(row);
  };
  const require = (id: string): Schedule => {
    const schedule = get(id);
    if (schedule === null) {
      throw notFound(id);
    }
    return schedule;
  };
  return {
    get,
    require,
    save(id: string, changes: Changes): Schedule {
      const next: Schedule = { ...require(id), ...changes };
      const { enabled, lastRunAt, lastTaskId, nextRunAt, updatedAt } = next;
      try {
        updateRow.run(enabled ? 1 : 0, lastRunAt, lastTaskId, nextRunAt, updatedAt, id);
      } catch (cause) {
        throw writeFailure(cause, { "foreign-key": () => taskNotFound(lastTaskId, cause) });
      }
      return next;
    },
    append<K extends EventKind>(schedule: Schedule, input: Omit<EventInput<K>, "repoId">): void {
      const scope = schedule.repoId === null ? {} : { repoId: schedule.repoId };
      events.append({ ...input, ...scope });
    },
  };
}

function setEnabled(db: Database, store: Store): ScheduleQueries["setEnabled"] {
  return db.transaction(
    (id: string, enabled: boolean, nextRunAt: string | null, at: string): Schedule => {
      const current = store.require(id);
      if (current.enabled === enabled) {
        return current;
      }
      const schedule = store.save(id, { enabled, nextRunAt, updatedAt: at });
      const kind = enabled ? "schedule.resumed" : "schedule.paused";
      store.append(schedule, { ts: at, kind, payload: { schedule } });
      return schedule;
    },
  );
}

function recordFired(db: Database, store: Store): ScheduleQueries["recordFired"] {
  return db.transaction((id: string, input: FiredInput): Schedule => {
    const { taskId, at, via, nextRunAt } = input;
    const changes = { lastRunAt: at, lastTaskId: taskId, nextRunAt, updatedAt: at };
    const schedule = store.save(id, changes);
    const payload = { scheduleId: id, bot: schedule.bot, via };
    store.append(schedule, { ts: at, taskId, kind: "schedule.fired", payload });
    return schedule;
  });
}

function recordSkipped(db: Database, store: Store): ScheduleQueries["recordSkipped"] {
  return db.transaction((id: string, input: SkippedInput): Schedule => {
    const { at, nextRunAt, ...skip } = input;
    const schedule = store.save(id, { nextRunAt, updatedAt: at });
    const payload = { scheduleId: id, bot: schedule.bot, ...skip };
    store.append(schedule, { ts: at, kind: "schedule.skipped", payload });
    return schedule;
  });
}

function recordMissed(db: Database, store: Store): ScheduleQueries["recordMissed"] {
  return db.transaction((id: string, input: MissedInput): Schedule => {
    const { at, nextRunAt, dueAt, caughtUp } = input;
    const schedule = store.save(id, { nextRunAt, updatedAt: at });
    const payload = { scheduleId: id, bot: schedule.bot, dueAt, caughtUp };
    store.append(schedule, { ts: at, kind: "schedule.missed", payload });
    return schedule;
  });
}

function notFound(id: string): LedgerError {
  return new LedgerError(`no schedule with id ${id}`, {
    code: "schedule-not-found",
    hint: "Run agn schedule list to see the schedules agn knows about.",
  });
}

function repoNotFound(id: string | null, cause: unknown): LedgerError {
  return new LedgerError(`no repo with id ${id}`, {
    code: "repo-not-found",
    hint: "Run agn repos to see the repos agn knows about.",
    cause,
  });
}

function taskNotFound(id: string | null, cause: unknown): LedgerError {
  return new LedgerError(`no task with id ${id}`, {
    code: "task-not-found",
    hint: "Run agn status to see the tasks agn knows about.",
    cause,
  });
}
