import type { Migration } from "../migrate.js";

// Additive only: a new table and its index, no existing table rebuilt and no row touched.
// `last_task_id` goes null when that run is deleted.
// The `repo_id` RESTRICT never fires: nothing deletes a repos row (`agn repo remove` sets
// status "removed"). Chunk 2 reports a schedule on a removed repo through `problem`.
export const schedules: Migration = {
  version: 8,
  name: "schedules",
  sql: `
CREATE TABLE schedules (
  id TEXT PRIMARY KEY,
  bot TEXT NOT NULL,
  trigger_json TEXT NOT NULL,
  enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
  catch_up INTEGER NOT NULL DEFAULT 0 CHECK (catch_up IN (0, 1)),
  repo_id TEXT REFERENCES repos(id) ON DELETE RESTRICT,
  prompt TEXT,
  last_run_at TEXT,
  last_task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  next_run_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX schedules_bot ON schedules(bot);
`,
};
