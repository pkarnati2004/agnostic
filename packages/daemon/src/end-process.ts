import { type HarnessId, isProcessAlive, run, signalGroup } from "@agnostic/core";
import { pidRunsHarness } from "@agnostic/executor-tmux";
import { harnessDefinition } from "@agnostic/registry";

const GRACE_MS = 5_000;
const POLL_MS = 100;

/**
 * "not-the-harness" is a pid the kernel handed to somebody else after the agent exited unseen;
 * "not-a-group-leader" is a harness agn did not start detached, such as a user's own in tmux.
 */
export type ProcessEnd = "signalled" | "gone" | "not-the-harness" | "not-a-group-leader";

/**
 * An adopted session runs in the person's own terminal, not on agn's tmux server, so its pid is
 * the only handle a stop has. The escalation matches the executor's (`executor-tmux/src/stop.ts`):
 * SIGTERM first, so a harness that exits on its own can write its last transcript line, then
 * SIGKILL once the grace period is over. The pid is checked against the harness's own process
 * names first: agn signals nothing it cannot show is still the agent it adopted.
 */
export async function endProcess(
  pid: number,
  harness: HarnessId,
  opts: { group?: boolean } = {},
): Promise<ProcessEnd> {
  if (!isProcessAlive(pid)) {
    return "gone";
  }
  if (!(await pidRunsHarness(pid, harnessDefinition(harness).processNames))) {
    return "not-the-harness";
  }
  if (opts.group !== true) {
    return escalate((sig) => signal(pid, sig));
  }
  // An unattended run nobody is waiting on any more: agn spawned it as its group's leader.
  return (await isDetachedLeader(pid)) ? endGroup(pid) : "not-a-group-leader";
}

/**
 * agn starts an unattended run detached: it leads its own group and has no terminal. A harness a
 * user started in a shell can lead a job's group too, but it has the shell's terminal.
 */
async function isDetachedLeader(pid: number): Promise<boolean> {
  // `ps` exits non-zero for a pid that has gone, which leads nothing.
  const listed = await run("ps", ["-o", "pgid=,tty=", "-p", String(pid)]).catch(() => null);
  const [pgid, tty] = listed === null ? [] : listed.stdout.trim().split(/\s+/);
  // No controlling terminal reads `??` on macOS and `?` on Linux.
  return Number(pgid) === pid && (tty === "??" || tty === "?");
}

/**
 * An unattended run agn spawned as the leader of its own process group: the harness and every
 * command or server it started. No name check, since the daemon is still waiting on that child.
 */
export function endGroup(pid: number): Promise<ProcessEnd> {
  return escalate((sig) => signalGroup(pid, sig));
}

async function escalate(send: (sig: NodeJS.Signals | 0) => boolean): Promise<ProcessEnd> {
  if (!send("SIGTERM")) {
    return "gone";
  }
  const deadline = Date.now() + GRACE_MS;
  while (Date.now() < deadline) {
    if (!send(0)) {
      return "signalled";
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  send("SIGKILL");
  return "signalled";
}

/** True when the signal reached a process. ESRCH is one that has gone; EPERM is one that is there. */
function signal(pid: number, sig: NodeJS.Signals | 0): boolean {
  try {
    process.kill(pid, sig);
    return true;
  } catch (cause) {
    return cause instanceof Error && "code" in cause && cause.code === "EPERM";
  }
}
