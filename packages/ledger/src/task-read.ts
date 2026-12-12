import type { Task } from "@agnostic/core";
import type { Database } from "better-sqlite3";
import type { EventQueries } from "./event-queries.js";
import type { TaskQueries } from "./task-queries.js";

/**
 * A run is unread when no `task.read` is newer than its latest `task.status`, so a run read once
 * and then resumed and finished again is unread again. Written against the `tasks` row in scope;
 * both subqueries walk `events_task(task_id, id)`.
 */
export const UNREAD_CLAUSE = `NOT EXISTS (
  SELECT 1 FROM events r WHERE r.task_id = tasks.id AND r.kind = 'task.read' AND r.id > (
    SELECT COALESCE(MAX(s.id), 0) FROM events s WHERE s.task_id = tasks.id AND s.kind = 'task.status'
  )
)`;

/** Reading is not the task's activity, so `updated_at` stays as it was. */
export function markTaskRead(
  db: Database,
  events: EventQueries,
  requireTask: (id: string) => Task,
): TaskQueries["markRead"] {
  const selectUnread = db.prepare(`SELECT 1 FROM tasks WHERE id = ? AND ${UNREAD_CLAUSE}`);
  return db.transaction((id: string): Task => {
    const current = requireTask(id);
    if (selectUnread.get(id) === undefined) {
      return current;
    }
    events.append({
      ts: new Date().toISOString(),
      taskId: id,
      repoId: current.repoId,
      kind: "task.read",
      payload: { status: current.status },
    });
    return current;
  });
}
