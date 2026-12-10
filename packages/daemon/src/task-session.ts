import {
  type ExecutorProvider,
  type HarnessId,
  isLive,
  isProcessAlive,
  type SessionHandle,
  sessionHandle,
  type Task,
  type TaskSession,
} from "@agnostic/core";
import { DaemonError } from "./error.js";

/**
 * What the ledger records after a launch, for a first run and for a resume alike. `sessionId` is
 * the harness's own thread: null unless a native resume is carrying one forward (ADR 008).
 */
export function launchedSession(
  harness: HarnessId,
  handle: SessionHandle,
  sessionId: string | null,
): TaskSession {
  return {
    harness,
    sessionId,
    tmuxSession: handle.tmuxSession,
    tmuxSocket: handle.tmuxSocket,
    launchId: handle.launchId,
    // agn launched this one, so the pane is what it watches, not a pid of its own.
    pid: null,
    cwd: handle.cwd,
    lastSeenAt: new Date().toISOString(),
  };
}

/**
 * The handle a client may put in a terminal, for `GET /tasks/:id/attach` and for the terminal
 * socket alike. ADR 014: a session started outside tmux is agn's to watch, never agn's to attach.
 */
export async function attachableHandle(
  executor: ExecutorProvider,
  task: Task,
): Promise<SessionHandle> {
  const handle = sessionHandle(task);
  if (handle === null && task.origin === "bot" && task.session?.tmuxSession === null) {
    // An unattended run has no terminal; its session opens through the harness's own resume.
    throw new DaemonError(`task ${task.id} runs unattended`, {
      code: "session-not-attachable",
      hint: `Run \`agn resume ${task.id}\` to open it as a session.`,
    });
  }
  if (handle === null && task.session?.tmuxSession === null) {
    throw new DaemonError(`task ${task.id} was started outside tmux and cannot be attached to`, {
      code: "session-not-attachable",
      hint: `When it exits, run \`agn resume ${task.id}\` to continue it here.`,
    });
  }
  if (handle === null || (await executor.sessionState(handle)) !== "running") {
    throw new DaemonError(`task ${task.id} has no session running`, {
      code: "session-not-running",
      hint: `Run \`agn resume ${task.id}\` to start it again.`,
    });
  }
  return handle;
}

/**
 * An open bot row is a harness still at work while its runner is tracked, even once the pid has
 * gone: the runner's `finish` is still to come and would settle a resumed row. An untracked row,
 * an orphan from before a restart, is at work only while its pid is alive.
 */
export function assertNotRunningUnattended(task: Task, tracked: boolean): void {
  const session = task.session;
  if (
    task.origin === "bot" &&
    isLive(task.status) &&
    session?.tmuxSession === null &&
    (tracked || (session.pid !== null && isProcessAlive(session.pid)))
  ) {
    throw new DaemonError(`task ${task.id} is running unattended`, {
      code: "task-running-unattended",
      hint: `Run \`agn stop ${task.id}\` first, or wait for it to end \`waiting\`.`,
    });
  }
}
