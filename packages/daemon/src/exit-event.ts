import type { SessionEvent, Task, TaskStatus } from "@agnostic/core";
import type { Ledger } from "@agnostic/ledger";

/** ADR 014: a tmux pane's exit becomes a status only for the session agn launched last. */
export async function recordExit(
  ledger: Ledger,
  settle: (task: Task, to: TaskStatus) => Promise<Task>,
  event: SessionEvent,
): Promise<void> {
  const task = ledger.tasks.get(event.taskId);
  // The session name carries the task id, so a file left by some other tool is not ours to read.
  if (task === null || task.session?.tmuxSession !== event.tmuxSession) {
    return;
  }
  // A resume takes the session name back, so an exit from the launch before it is not this one's.
  if (event.launchId !== null && task.session.launchId !== event.launchId) {
    return;
  }
  await settle(task, statusFor(event.exitCode));
}

function statusFor(exitCode: number | null): TaskStatus {
  if (exitCode === null) {
    return "stopped";
  }
  return exitCode === 0 ? "done" : "failed";
}
