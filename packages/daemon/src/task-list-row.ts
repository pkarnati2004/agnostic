import { isDirectory, type Task, type TaskListRow } from "@agnostic/core";

/**
 * Whether the worktree the task ran in is on disk, checked outside the transaction so the stats do
 * not hold the database. A folder or adopted task never had one, so it is never present.
 */
export async function taskListRow(task: Task): Promise<TaskListRow> {
  const worktreePresent = task.worktreePath !== null && (await isDirectory(task.worktreePath));
  return { ...task, worktreePresent };
}
