import type { Migration } from "../migrate.js";

// Adds the `clients` table for inbound remote MCP client tokens (hashed digests only, active names
// unique via partial index) and rebuilds `tasks` to widen `origin` with 'client' and add `started_by`.
export const clientsAndTaskOrigin: Migration = {
  version: 9,
  name: "clients-and-task-origin",
  sql: `
CREATE TABLE clients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  token_digest TEXT NOT NULL UNIQUE,
  limits_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT
);

CREATE UNIQUE INDEX clients_name_active ON clients(name) WHERE revoked_at IS NULL;

CREATE TABLE tasks_new (
  id TEXT PRIMARY KEY,
  repo_id TEXT NOT NULL REFERENCES repos(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  prompt TEXT NOT NULL,
  profile_id TEXT NOT NULL,
  worktree_path TEXT,
  branch TEXT,
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'waiting', 'done', 'failed', 'stopped')),
  origin TEXT NOT NULL DEFAULT 'agn' CHECK (origin IN ('agn', 'adopted', 'bot', 'client')),
  base_commit TEXT,
  compare_id TEXT,
  bot TEXT,
  started_by TEXT,
  session_json TEXT,
  recommendation_json TEXT,
  parent_task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT INTO tasks_new (id, repo_id, title, prompt, profile_id, worktree_path, branch, status,
    origin, base_commit, compare_id, bot, session_json, recommendation_json, parent_task_id,
    created_at, updated_at)
  SELECT id, repo_id, title, prompt, profile_id, worktree_path, branch, status,
    origin, base_commit, compare_id, bot, session_json, recommendation_json, parent_task_id,
    created_at, updated_at
  FROM tasks;

DROP TABLE tasks;

ALTER TABLE tasks_new RENAME TO tasks;

CREATE INDEX tasks_repo_status ON tasks(repo_id, status, created_at);
CREATE INDEX tasks_compare ON tasks(compare_id);
`,
};
