import type { Migration } from "../migrate.js";

// A bot run is a task (origin 'bot', the bot's name in `bot`), and a run with no repo belongs to
// the one repo row of kind 'home'. SQLite cannot widen a CHECK in place, so both tables are rebuilt
// as 004 rebuilt repos: every row is copied unchanged, and the runner turns foreign keys off around
// the migration and checks the rows before it commits. Dropping `tasks` drops its indexes, so they
// are created again on the new table.
export const homeRepoAndTaskBot: Migration = {
  version: 7,
  name: "home-repo-and-task-bot",
  sql: `
CREATE TABLE repos_new (
  id TEXT PRIMARY KEY,
  path TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('git', 'folder', 'home')),
  name TEXT NOT NULL,
  added_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived', 'removed'))
);

INSERT INTO repos_new (id, path, kind, name, added_at, status)
  SELECT id, path, kind, name, added_at, status FROM repos;

DROP TABLE repos;

ALTER TABLE repos_new RENAME TO repos;

CREATE TABLE tasks_new (
  id TEXT PRIMARY KEY,
  repo_id TEXT NOT NULL REFERENCES repos(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  prompt TEXT NOT NULL,
  profile_id TEXT NOT NULL,
  worktree_path TEXT,
  branch TEXT,
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'waiting', 'done', 'failed', 'stopped')),
  origin TEXT NOT NULL DEFAULT 'agn' CHECK (origin IN ('agn', 'adopted', 'bot')),
  base_commit TEXT,
  compare_id TEXT,
  bot TEXT,
  session_json TEXT,
  recommendation_json TEXT,
  parent_task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT INTO tasks_new (id, repo_id, title, prompt, profile_id, worktree_path, branch, status,
    origin, base_commit, compare_id, session_json, recommendation_json, parent_task_id,
    created_at, updated_at)
  SELECT id, repo_id, title, prompt, profile_id, worktree_path, branch, status,
    origin, base_commit, compare_id, session_json, recommendation_json, parent_task_id,
    created_at, updated_at
  FROM tasks;

DROP TABLE tasks;

ALTER TABLE tasks_new RENAME TO tasks;

CREATE INDEX tasks_repo_status ON tasks(repo_id, status, created_at);
CREATE INDEX tasks_compare ON tasks(compare_id);
`,
};
