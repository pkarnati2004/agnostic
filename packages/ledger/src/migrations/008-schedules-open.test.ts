import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { openLedger } from "../ledger.js";
import { readAll, version6Database } from "./007-fixture.js";

describe("migration 008 from a version 6 database", () => {
  it("runs 007 and 008 in one open, keeps every row, and reports version 8", () => {
    const path = version6Database();
    const before = readAll(path);
    openLedger(path).close();
    const after = readAll(path);
    expect(after.repos).toEqual(before.repos);
    expect(after.usage).toEqual(before.usage);
    expect(after.outcomes).toEqual(before.outcomes);
    expect(after.events).toEqual(before.events);
    expect(after.tasks).toEqual(
      before.tasks?.map((row) => ({ ...row, bot: null, started_by: null })),
    );
    const db = new Database(path, { readonly: true });
    const versions = db.prepare("SELECT version FROM schema_version ORDER BY version").all();
    expect(versions).toContainEqual({ version: 7 });
    expect(versions).toContainEqual({ version: 8 });
    expect(db.pragma("foreign_key_check")).toEqual([]);
    db.close();
  });

  it("indexes schedules on bot only", () => {
    const path = version6Database();
    openLedger(path).close();
    const db = new Database(path, { readonly: true });
    expect(db.pragma("index_info(schedules_bot)")).toMatchObject([{ name: "bot" }]);
    db.close();
  });

  it("opens with foreign keys on", () => {
    const path = version6Database();
    const ledger = openLedger(path);
    expect(() =>
      ledger.schedules.insert({
        id: "s4c8h2wxyz",
        bot: "daily",
        trigger: { kind: "every", everyMs: 60_000 },
        enabled: true,
        catchUp: false,
        repoId: "nnnnnnnnnn",
        prompt: null,
        nextRunAt: null,
        createdAt: "2026-12-10T12:00:00.000Z",
        updatedAt: "2026-12-10T12:00:00.000Z",
      }),
    ).toThrowError(expect.objectContaining({ code: "repo-not-found" }));
    ledger.close();
  });

  it("re-opens a version 8 database and applies nothing", () => {
    const path = version6Database();
    openLedger(path).close();
    const first = readAll(path);
    openLedger(path).close();
    expect(readAll(path)).toEqual(first);
    const db = new Database(path, { readonly: true });
    expect(db.prepare("SELECT MAX(version) AS v FROM schema_version").get()).toEqual({ v: 9 });
    db.close();
  });
});
