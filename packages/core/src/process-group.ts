/** How long a timed-out group has between SIGTERM and SIGKILL. */
const GROUP_GRACE_MS = 5_000;

/** Signal 0 checks for a process without touching it; EPERM still means something is there. */
export function isProcessAlive(pid: number): boolean {
  return sendSignal(pid, 0);
}

/**
 * Signals the process group `pid` leads (a `run` with `ownGroup`), and never the bare pid: once the
 * leader is reaped its pid can be handed to an unrelated process, but not while its group lives on.
 * True when the signal reached a process; signal 0 only asks whether one is there.
 */
export function signalGroup(pid: number, signal: NodeJS.Signals | 0): boolean {
  return sendSignal(-pid, signal);
}

/** ESRCH is a target that has gone; EPERM is one that is there and not ours to signal. */
function sendSignal(target: number, signal: NodeJS.Signals | 0): boolean {
  try {
    process.kill(target, signal);
    return true;
  } catch (cause) {
    return cause instanceof Error && "code" in cause && cause.code === "EPERM";
  }
}

type GroupDeadline = { timedOut: boolean; clear: () => void };

/** SIGTERM to the group at the deadline, SIGKILL to whatever of it is left after the grace. */
export function groupDeadline(pid: number, timeoutMs: number | undefined): GroupDeadline {
  const deadline: GroupDeadline = { timedOut: false, clear: () => undefined };
  if (timeoutMs === undefined) {
    return deadline;
  }
  const timer = setTimeout(() => {
    deadline.timedOut = true;
    signalGroup(pid, "SIGTERM");
    // Left to fire after `clear`: unref'd, and a group that has gone answers ESRCH.
    setTimeout(() => signalGroup(pid, "SIGKILL"), GROUP_GRACE_MS).unref();
  }, timeoutMs);
  deadline.clear = () => clearTimeout(timer);
  return deadline;
}
