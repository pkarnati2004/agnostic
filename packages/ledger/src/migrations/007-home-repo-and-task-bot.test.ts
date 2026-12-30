import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { openLedger } from "../ledger.js";
import { migrate } from "../migrate.js";
import {
  CHILD,
  COMPARE_ID,
  COMPARED,
  GIT,
  insertTask,
  now,
  PARENT,
  type Rows,
  readAll,
  version6Database,
} from "./007-fixture.js";

function migrated(): { path: string; before: Rows } {
  const path = version6Database();
  const before = readAll(path);
  openLedger(path).close();
  return { path, before };
}

describe("migration 007", () => {
  it("copies every repo, task, usage, outcome and event row unchanged", () => {
    const { path, before } = migrated();
    const after = readAll(path);
    expect(after.repos).toEqual(before.repos);
    expect(after.tasks).toEqual(
      before.tasks?.map((row) => ({ ...row, bot: null, started_by: null })),
    );
    expect(after.usage).toEqual(before.usage);
    expect(after.outcomes).toEqual(before.outcomes);
    expect(after.events).toEqual(before.events);
    expect(after.tasks).toHaveLength(7);
    expect(after.repos).toHaveLength(3);
    expect(after.usage).toHaveLength(2);
    const tasks = after.tasks ?? [];
    expect((after.usage ?? []).map((row) => row.task_id)).toContain(null);
    expect(new Set(tasks.map((row) => row.status))).toEqual(
      new Set(["done", "running", "stopped", "failed", "queued", "waiting"]),
    );
    expect(tasks.filter((row) => row.compare_id === COMPARE_ID)).toHaveLength(2);
    expect(tasks.filter((row) => row.origin === "adopted")).toHaveLength(1);
  });

  it("leaves no dangling foreign key and keeps both task indexes", () => {
    const { path } = migrated();
    const db = new Database(path, { readonly: true });
    expect(db.pragma("foreign_key_check")).toEqual([]);
    const indexes = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'tasks'")
      .all() as { name: string }[];
    expect(indexes.map((row) => row.name)).toEqual(
      expect.arrayContaining(["tasks_repo_status", "tasks_compare"]),
    );
    db.close();
  });

  it("records version 7 and applies nothing when migrated again", () => {
    const { path } = migrated();
    const db = new Database(path);
    const versions = db.prepare("SELECT version FROM schema_version ORDER BY version").all();
    expect(versions).toContainEqual({ version: 7 });
    expect(migrate(db)).toEqual([]);
    db.close();
    const again = readAll(path);
    openLedger(path).close();
    expect(readAll(path)).toEqual(again);
  });

  it("enforces both CHECK constraints on insert", () => {
    const { path } = migrated();
    const db = new Database(path);
    const addRepo = (id: string, kind: string) =>
      db
        .prepare("INSERT INTO repos (id, path, kind, name, added_at) VALUES (?, ?, ?, 'x', ?)")
        .run(id, `/tmp/${id}`, kind, now);
    expect(() => addRepo("h1nopexyz1", "nope")).toThrowError(/CHECK constraint failed/);
    expect(() => addRepo("h2homexyz2", "home")).not.toThrow();
    const addTask = (id: string, origin: string) =>
      insertTask(db, [
        id,
        GIT,
        "t",
        "p",
        "claude-code",
        null,
        null,
        "queued",
        origin,
        null,
        null,
        null,
        null,
        null,
        now,
        now,
      ]);
    expect(() => addTask("t1nopexyz1", "nope")).toThrowError(/CHECK constraint failed/);
    expect(() => addTask("t2botxyz22", "bot")).not.toThrow();
    db.close();
  });

  it("accepts a home repo and a bot task, and still refuses values the CHECKs do not name", () => {
    const { path } = migrated();
    const db = new Database(path);
    db.prepare(
      "INSERT INTO repos (id, path, kind, name, added_at) VALUES ('h4m2m3wxyz', '/tmp/runs', 'home', 'home', ?)",
    ).run(now);
    db.prepare("UPDATE tasks SET origin = 'bot', bot = 'daily' WHERE id = ?").run(COMPARED);
    expect(() => db.prepare("UPDATE repos SET kind = 'cloud' WHERE id = ?").run(GIT)).toThrowError(
      /CHECK constraint failed/,
    );
    expect(() =>
      db.prepare("UPDATE tasks SET origin = 'cron' WHERE id = ?").run(PARENT),
    ).toThrowError(/CHECK constraint failed/);
    db.close();
  });

  it("reads a migrated row with no bot, and refuses a task whose repo is missing", () => {
    const { path } = migrated();
    const ledger = openLedger(path);
    const parent = ledger.tasks.get(PARENT);
    expect(parent).toMatchObject({ origin: "agn", bot: null, compareId: null });
    expect(ledger.tasks.get(CHILD)?.parentTaskId).toBe(PARENT);
    if (parent !== null) {
      expect(() =>
        ledger.tasks.insert({ ...parent, id: "t9z9z2wxyz", repoId: "nnnnnnnnnn" }),
      ).toThrowError(expect.objectContaining({ code: "repo-not-found" }));
    }
    ledger.close();
  });
});
