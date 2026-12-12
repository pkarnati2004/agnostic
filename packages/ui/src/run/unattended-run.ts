import type { TaskListRow } from "@agnostic/core";

/**
 * A bot run with no terminal behind it. An unattended run's row carries no tmux handle; every way
 * of reopening it in a session (resume, `--attach`) writes one, and nothing clears it after.
 */
export function isUnattendedRun(task: Pick<TaskListRow, "origin" | "session">): boolean {
  return task.origin === "bot" && (task.session === undefined || task.session.tmuxSession === null);
}
