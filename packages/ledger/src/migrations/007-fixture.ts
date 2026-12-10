import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { migrate } from "../migrate.js";
import { initial } from "./001-initial.js";
import { taskBaseCommit } from "./002-task-base-commit.js";
import { repoStatus } from "./003-repo-status.js";
import { repoStatusRemoved } from "./004-repo-status-removed.js";
import { harnessIds } from "./005-harness-ids.js";
import { taskCompareId } from "./006-task-compare-id.js";

export const now = "2026-12-10T10:00:00.000Z";
export const GIT = "r3n9v2wxyz";
const FOLDER = "r7k2m4pqrs";
export const PARENT = "t3n9v2wxyz";
export const CHILD = "t4p8q2wxyz";
export const COMPARED = "t5r7s2wxyz";
const SIBLING = "t5r8s2wxyz";
const ARCHIVED = "r8k2m4pqrt";
const QUEUED = "t7q2u2wxyz";
const WAITING = "t8w2a2wxyz";
export const COMPARE_ID = "c4m2p3wxyz";

export type Rows = Record<string, Record<string, unknown>[]>;

const TABLES: Record<string, string> = {
  repos: "id",
  tasks: "id",
  usage: "id",
  outcomes: "task_id",
  events: "id",
};

export function insertTask(db: Database.Database, values: (string | null)[]): void {
  db.prepare(
    `INSERT INTO tasks (id, repo_id, title, prompt, profile_id, worktree_path, branch, status,
       origin, base_commit, compare_id, session_json, recommendation_json, parent_task_id,
       created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(...values);
}

/** Repos of both kinds, a handoff chain, a compare sibling, an adopted task, usage, outcomes, events. */
function seed(db: Database.Database): void {
  const repo = db.prepare(
    "INSERT INTO repos (id, path, kind, name, added_at, status) VALUES (?, ?, ?, ?, ?, ?)",
  );
  repo.run(GIT, "/tmp/petal", "git", "petal", now, "active");
  repo.run(FOLDER, "/tmp/notes", "folder", "notes", now, "removed");
  repo.run(ARCHIVED, "/tmp/old", "git", "old", now, "archived");
  const session = JSON.stringify({
    harness: "claude-code",
    sessionId: "s1",
    tmuxSession: "agn-t3n9v2wxyz",
    cwd: "/tmp/w/1",
    lastSeenAt: now,
  });
  insertTask(db, [
    PARENT,
    GIT,
    "split the parser",
    "split it",
    "claude-code:opus:native",
    "/tmp/w/1",
    "agn/split-1",
    "done",
    "agn",
    "9f1c0de",
    null,
    session,
    null,
    null,
    now,
    now,
  ]);
  insertTask(db, [
    CHILD,
    GIT,
    "split the parser",
    "carry on",
    "codex:gpt-5:native",
    "/tmp/w/2",
    "agn/split-1",
    "running",
    "agn",
    null,
    null,
    null,
    null,
    PARENT,
    now,
    now,
  ]);
  insertTask(db, [
    COMPARED,
    GIT,
    "try it",
    "try it",
    "pi:default:native",
    null,
    null,
    "stopped",
    "agn",
    null,
    COMPARE_ID,
    null,
    '{"recommended":{"profileId":"pi:default:native"}}',
    null,
    now,
    now,
  ]);
  insertTask(db, [
    SIBLING,
    GIT,
    "try it",
    "try it",
    "codex:gpt-5:native",
    null,
    null,
    "done",
    "agn",
    null,
    COMPARE_ID,
    null,
    null,
    null,
    now,
    now,
  ]);
  for (const [id, status] of [
    [QUEUED, "queued"],
    [WAITING, "waiting"],
  ] as const) {
    insertTask(db, [
      id,
      ARCHIVED,
      id,
      "p",
      "claude-code",
      null,
      null,
      status,
      "agn",
      null,
      null,
      null,
      null,
      null,
      now,
      now,
    ]);
  }
  insertTask(db, [
    "t6a7d2wxyq",
    FOLDER,
    "adopted",
    "",
    "claude-code",
    null,
    null,
    "failed",
    "adopted",
    null,
    null,
    session,
    null,
    null,
    now,
    now,
  ]);
  const usage = db.prepare(
    `INSERT INTO usage (ts, task_id, harness, model, tokens, tokens_input, tokens_output,
       tokens_cache_read, tokens_cache_write, cost_usd, source, ref)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  usage.run(now, PARENT, "claude-code", "opus", 100, 60, 40, 5, 2, 0.02, "hook", "ref-1");
  usage.run(now, null, "codex", null, 7, null, null, null, null, null, "transcript", "ref-2");
  db.prepare(
    `INSERT INTO outcomes (task_id, tests_before, tests_after, accepted, reverted, agent_lines,
       human_changed_lines, human_edit_ratio, duration_sec, cost_usd, tokens, resolved_model,
       recorded_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(PARENT, 1, 1, 1, 0, 40, 10, 0.25, 120, 0.02, 100, "opus", now);
  db.prepare(
    "INSERT INTO events (ts, task_id, repo_id, kind, payload_json) VALUES (?, ?, ?, ?, ?)",
  ).run(now, PARENT, GIT, "task.handoff", JSON.stringify({ childId: CHILD }));
}

export function readAll(path: string): Rows {
  const db = new Database(path, { readonly: true });
  const rows: Rows = {};
  for (const [table, key] of Object.entries(TABLES)) {
    rows[table] = db.prepare(`SELECT * FROM ${table} ORDER BY ${key}`).all() as Rows[string];
  }
  db.close();
  return rows;
}

/** A database written by a build that knew the first six migrations and nothing after them. */
export function version6Database(): string {
  const path = join(mkdtempSync(join(tmpdir(), "agn-migration-")), "agnostic.db");
  const db = new Database(path);
  migrate(db, [initial, taskBaseCommit, repoStatus, repoStatusRemoved, harnessIds, taskCompareId]);
  seed(db);
  db.close();
  return path;
}
