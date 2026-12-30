import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { migrate } from "../migrate.js";
import { initial } from "./001-initial.js";
import { taskBaseCommit } from "./002-task-base-commit.js";
import { repoStatus } from "./003-repo-status.js";
import { repoStatusRemoved } from "./004-repo-status-removed.js";
import { harnessIds } from "./005-harness-ids.js";
import { taskCompareId } from "./006-task-compare-id.js";
import { homeRepoAndTaskBot } from "./007-home-repo-and-task-bot.js";
import { schedules } from "./008-schedules.js";
import { clientsAndTaskOrigin } from "./009-clients-and-task-origin.js";

const THROUGH_008 = [
  initial,
  taskBaseCommit,
  repoStatus,
  repoStatusRemoved,
  harnessIds,
  taskCompareId,
  homeRepoAndTaskBot,
  schedules,
];

describe("migration 009 clients-and-task-origin", () => {
  it("migrates a 008 database preserving tasks, bot values, usage, outcomes and handoff links", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    try {
      migrate(db, THROUGH_008);
      db.prepare(
        `INSERT INTO repos (id, path, kind, name, added_at, status)
         VALUES ('r100000001', '/repo', 'git', 'api', '2026-10-01T00:00:00.000Z', 'active')`,
      ).run();
      db.prepare(
        `INSERT INTO tasks (id, repo_id, title, prompt, profile_id, status, origin, bot, created_at, updated_at)
         VALUES ('t100000001', 'r100000001', 'parent', 'p', 'claude-code:default:native', 'done', 'bot', 'daily', '2026-10-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z')`,
      ).run();
      db.prepare(
        `INSERT INTO tasks (id, repo_id, title, prompt, profile_id, status, origin, parent_task_id, created_at, updated_at)
         VALUES ('t100000002', 'r100000001', 'child', 'p', 'codex:default:native', 'running', 'agn', 't100000001', '2026-10-01T00:01:00.000Z', '2026-10-01T00:01:00.000Z')`,
      ).run();
      db.prepare(
        `INSERT INTO outcomes (task_id, duration_sec, tokens, recorded_at)
         VALUES ('t100000001', 12.5, 400, '2026-10-01T00:02:00.000Z')`,
      ).run();

      expect(migrate(db, [...THROUGH_008, clientsAndTaskOrigin])).toEqual([9]);

      const rows = db
        .prepare("SELECT id, origin, bot, started_by, parent_task_id FROM tasks ORDER BY id")
        .all();
      expect(rows).toEqual([
        { id: "t100000001", origin: "bot", bot: "daily", started_by: null, parent_task_id: null },
        {
          id: "t100000002",
          origin: "agn",
          bot: null,
          started_by: null,
          parent_task_id: "t100000001",
        },
      ]);
      expect(db.prepare("SELECT COUNT(*) AS c FROM outcomes").get()).toEqual({ c: 1 });
      // Accepts origin = 'client' and started_by after migration.
      db.prepare(
        `INSERT INTO tasks (id, repo_id, title, prompt, profile_id, status, origin, started_by, created_at, updated_at)
         VALUES ('t100000003', 'r100000001', 'remote', 'p', 'claude-code:default:native', 'queued', 'client', 'rakazo', '2026-10-01T00:03:00.000Z', '2026-10-01T00:03:00.000Z')`,
      ).run();
      expect(db.prepare("SELECT started_by FROM tasks WHERE id = 't100000003'").get()).toEqual({
        started_by: "rakazo",
      });
    } finally {
      db.close();
    }
  });
});
