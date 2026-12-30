import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { openLedger } from "../ledger.js";
import { migrate } from "../migrate.js";
import { initial } from "./001-initial.js";
import { taskBaseCommit } from "./002-task-base-commit.js";
import { repoStatus } from "./003-repo-status.js";
import { repoStatusRemoved } from "./004-repo-status-removed.js";
import { harnessIds } from "./005-harness-ids.js";
import { taskCompareId } from "./006-task-compare-id.js";
import { COMPARED, GIT, now, PARENT, type Rows, readAll, version6Database } from "./007-fixture.js";
import { homeRepoAndTaskBot } from "./007-home-repo-and-task-bot.js";

/** The 007 fixture brought to version 7: what a B5 build leaves behind. */
function version7Database(): string {
  const path = version6Database();
  const db = new Database(path);
  migrate(db, [
    initial,
    taskBaseCommit,
    repoStatus,
    repoStatusRemoved,
    harnessIds,
    taskCompareId,
    homeRepoAndTaskBot,
  ]);
  db.close();
  return path;
}

function migrated(): { path: string; before: Rows } {
  const path = version7Database();
  const before = readAll(path);
  openLedger(path).close();
  return { path, before };
}

function openWithForeignKeys(path: string): Database.Database {
  const db = new Database(path);
  db.pragma("foreign_keys = ON");
  return db;
}

const insertSql = `INSERT INTO schedules (id, bot, trigger_json, enabled, catch_up, repo_id,
    last_task_id, created_at, updated_at) VALUES (?, 'daily', '{}', ?, ?, ?, ?, ?, ?)`;

function insertSchedule(
  db: Database.Database,
  row: { id: string; enabled?: number; catchUp?: number; repoId?: string; lastTaskId?: string },
): void {
  db.prepare(insertSql).run(
    row.id,
    row.enabled ?? 1,
    row.catchUp ?? 0,
    row.repoId ?? null,
    row.lastTaskId ?? null,
    now,
    now,
  );
}

describe("migration 008", () => {
  it("leaves every existing row equal and the new table empty", () => {
    const { path, before } = migrated();
    const after = readAll(path);
    expect(after.repos).toEqual(before.repos);
    expect(after.usage).toEqual(before.usage);
    expect(after.outcomes).toEqual(before.outcomes);
    expect(after.events).toEqual(before.events);
    expect(after.tasks).toEqual(before.tasks?.map((row) => ({ ...row, started_by: null })));
    expect(before.tasks).toHaveLength(7);
    const db = new Database(path, { readonly: true });
    expect(db.prepare("SELECT COUNT(*) AS n FROM schedules").get()).toEqual({ n: 0 });
    expect(db.pragma("foreign_key_check")).toEqual([]);
    const indexes = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'schedules'")
      .all();
    expect(indexes).toContainEqual({ name: "schedules_bot" });
    db.close();
  });

  it("records version 8 and applies nothing when migrated again", () => {
    const { path } = migrated();
    const db = new Database(path);
    const versions = db.prepare("SELECT version, name FROM schema_version ORDER BY version").all();
    expect(versions).toContainEqual({ version: 8, name: "schedules" });
    expect(migrate(db)).toEqual([]);
    db.close();
    const again = readAll(path);
    openLedger(path).close();
    expect(readAll(path)).toEqual(again);
  });

  it("refuses enabled and catch_up values other than 0 and 1, and defaults catch_up to 0", () => {
    const { path } = migrated();
    const db = openWithForeignKeys(path);
    expect(() => insertSchedule(db, { id: "s1e2n3wxyz", enabled: 2 })).toThrowError(
      /CHECK constraint failed/,
    );
    expect(() => insertSchedule(db, { id: "s2c2u3wxyz", catchUp: 2 })).toThrowError(
      /CHECK constraint failed/,
    );
    db.prepare(
      "INSERT INTO schedules (id, bot, trigger_json, enabled, created_at, updated_at) VALUES ('s3d2f3wxyz', 'daily', '{}', 1, ?, ?)",
    ).run(now, now);
    expect(db.prepare("SELECT catch_up FROM schedules WHERE id = 's3d2f3wxyz'").get()).toEqual({
      catch_up: 0,
    });
    db.close();
  });

  it("refuses a repo_id and a last_task_id no row has", () => {
    const { path } = migrated();
    const db = openWithForeignKeys(path);
    expect(() => insertSchedule(db, { id: "s4r2p3wxyz", repoId: "nnnnnnnnnn" })).toThrowError(
      /FOREIGN KEY constraint failed/,
    );
    expect(() => insertSchedule(db, { id: "s5t2k3wxyz", lastTaskId: "nnnnnnnnnn" })).toThrowError(
      /FOREIGN KEY constraint failed/,
    );
    expect(() =>
      insertSchedule(db, { id: "s6o2k3wxyz", repoId: GIT, lastTaskId: PARENT }),
    ).not.toThrow();
    db.close();
  });

  it("nulls last_task_id when that task is deleted, and keeps the schedule", () => {
    const { path } = migrated();
    const db = openWithForeignKeys(path);
    insertSchedule(db, { id: "s7n2l3wxyz", repoId: GIT, lastTaskId: COMPARED });
    db.prepare("DELETE FROM tasks WHERE id = ?").run(COMPARED);
    expect(db.prepare("SELECT last_task_id FROM schedules WHERE id = 's7n2l3wxyz'").get()).toEqual({
      last_task_id: null,
    });
    db.close();
  });
});
