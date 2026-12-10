import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isProcessAlive, run } from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { endGroup } from "./end-process.js";
import { waitFor } from "./test-daemon.js";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "agn-end-group-"));
});

afterEach(() => rm(dir, { recursive: true, force: true }));

/** A group leader and its child, both deaf to SIGTERM, the way a harness that traps it would be. */
async function deafGroup(): Promise<{ pid: number; child: number; exit: Promise<unknown> }> {
  const file = join(dir, "child.pid");
  let pid = 0;
  const exit = run(
    "sh",
    ["-c", `trap "" TERM; sleep 30 > /dev/null 2>&1 & echo $! > ${file}; wait`],
    { ownGroup: true, onSpawn: (spawned) => (pid = spawned) },
  ).catch((cause: unknown) => cause);
  let child = 0;
  await waitFor("the child to start", async () => {
    child = Number((await readFile(file, "utf8").catch(() => "")).trim());
    return child > 0;
  });
  return { pid, child, exit };
}

describe("endGroup", () => {
  it("SIGKILLs a group that ignores the SIGTERM once the grace is over", async () => {
    const { pid, child, exit } = await deafGroup();
    expect(await endGroup(pid)).toBe("signalled");
    await exit;
    await waitFor("the leader to be gone", () => !isProcessAlive(pid));
    await waitFor("the child to be gone", () => !isProcessAlive(child));
  }, 15_000);

  it("answers gone for a group that has already ended", async () => {
    let pid = 0;
    await run("sh", ["-c", "exit 0"], { ownGroup: true, onSpawn: (spawned) => (pid = spawned) });
    expect(await endGroup(pid)).toBe("gone");
  });
});
