import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ProcessError } from "./error.js";
import { run } from "./process.js";
import { isProcessAlive, signalGroup } from "./process-group.js";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "agn-process-group-"));
});

afterEach(() => rm(dir, { recursive: true, force: true }));

/** Polls: a killed child is gone only once node has reaped it. */
async function gone(pid: number): Promise<boolean> {
  const deadline = Date.now() + 3_000;
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) {
      return true;
    }
    await new Promise((tick) => setTimeout(tick, 25));
  }
  return false;
}

/** A shell that starts a `sleep` with its output closed, writes that pid down, and becomes a sleep. */
function parentAndChild(file: string): string {
  return `sleep 30 > /dev/null 2>&1 & echo $! > ${file}; exec sleep 30`;
}

/** The same shell, deaf to SIGTERM: `trap ""` is inherited, so the sleep it starts ignores it too. */
function deafParentAndChild(file: string): string {
  return `trap "" TERM; ${parentAndChild(file)}`;
}

/** For `onSpawn`, which cannot await: blocks until the shell has written its child's pid. */
function childPidSync(file: string): number {
  const deadline = Date.now() + 3_000;
  while (Date.now() < deadline) {
    const text = existsSync(file) ? readFileSync(file, "utf8").trim() : "";
    if (text !== "") {
      return Number(text);
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
  }
  throw new Error(`${file} never held a pid`);
}

async function childPid(file: string): Promise<number> {
  const deadline = Date.now() + 3_000;
  while (Date.now() < deadline) {
    const text = await readFile(file, "utf8").catch(() => "");
    if (text.trim() !== "") {
      return Number(text.trim());
    }
    await new Promise((tick) => setTimeout(tick, 25));
  }
  throw new Error(`${file} never held a pid`);
}

describe("onSpawn", () => {
  it("is called with the child's pid before the child exits", async () => {
    let seen = 0;
    await run("sh", ["-c", "exit 0"], { onSpawn: (pid) => (seen = pid) });
    expect(seen).toBeGreaterThan(0);
  });

  it("kills the child and rejects with what it threw", async () => {
    const thrown = new Error("the ledger said no");
    let pid = 0;
    const error = await run("sleep", ["30"], {
      onSpawn: (spawned) => {
        pid = spawned;
        throw thrown;
      },
    }).catch((cause: unknown) => cause);
    expect(error).toBe(thrown);
    expect(await gone(pid)).toBe(true);
  });

  it("kills the whole group of an ownGroup run", async () => {
    const file = join(dir, "child.pid");
    let pid = 0;
    let child = 0;
    const error = await run("sh", ["-c", parentAndChild(file)], {
      ownGroup: true,
      onSpawn: (spawned) => {
        pid = spawned;
        // The child has to exist before the throw, or there is no grandchild to look for.
        child = childPidSync(file);
        throw new Error("no");
      },
    }).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(Error);
    expect(await gone(pid)).toBe(true);
    expect(await gone(child)).toBe(true);
  });
});

describe("ownGroup", () => {
  it("ends the child's own children at the timeout, and reports a timeout", async () => {
    const file = join(dir, "child.pid");
    let pid = 0;
    const running = run("sh", ["-c", parentAndChild(file)], {
      ownGroup: true,
      timeoutMs: 300,
      onSpawn: (spawned) => (pid = spawned),
    }).catch((cause: unknown) => cause);
    const child = await childPid(file);
    const error = await running;
    expect(error).toBeInstanceOf(ProcessError);
    expect((error as ProcessError).code).toBe("process-timeout");
    expect(await gone(pid)).toBe(true);
    expect(await gone(child)).toBe(true);
  });

  it("leaves the child's children running without it: the control for the case above", async () => {
    const file = join(dir, "child.pid");
    const error = await run("sh", ["-c", parentAndChild(file)], { timeoutMs: 300 }).catch(
      (cause: unknown) => cause,
    );
    expect((error as ProcessError).code).toBe("process-timeout");
    const child = await childPid(file);
    expect(isProcessAlive(child)).toBe(true);
    process.kill(child, "SIGKILL");
  });
});

describe("ownGroup past its deadline", () => {
  it("SIGKILLs a group that ignores the SIGTERM once the grace is over", async () => {
    const file = join(dir, "child.pid");
    let pid = 0;
    const running = run("sh", ["-c", deafParentAndChild(file)], {
      ownGroup: true,
      timeoutMs: 300,
      onSpawn: (spawned) => (pid = spawned),
    }).catch((cause: unknown) => cause);
    const child = await childPid(file);
    const error = await running;
    expect((error as ProcessError).code).toBe("process-timeout");
    expect(await gone(pid)).toBe(true);
    expect(await gone(child)).toBe(true);
  }, 15_000);

  it("reports a timeout for a child that traps the SIGTERM and exits 0", async () => {
    const error = await run("sh", ["-c", `trap "exit 0" TERM; sleep 30 & wait`], {
      ownGroup: true,
      timeoutMs: 300,
    }).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(ProcessError);
    expect((error as ProcessError).code).toBe("process-timeout");
    expect((error as ProcessError).exitCode).toBe(0);
  });
});

describe("ownGroup after the child exits", () => {
  it("ends the tool processes the child left behind", async () => {
    const file = join(dir, "child.pid");
    await run("sh", ["-c", `sleep 30 > /dev/null 2>&1 & echo $! > ${file}; exit 0`], {
      ownGroup: true,
    });
    expect(await gone(await childPid(file))).toBe(true);
  });

  it("does not wait on a tool process that still holds stdout", async () => {
    const started = Date.now();
    const result = await run("sh", ["-c", "sleep 30 & echo done"], {
      ownGroup: true,
      timeoutMs: 20_000,
    });
    expect(result.stdout).toBe("done");
    expect(Date.now() - started).toBeLessThan(5_000);
  });
});

describe("signalGroup", () => {
  it("answers false for a pid with no process and no group", () => {
    expect(signalGroup(2 ** 22 - 7, 0)).toBe(false);
  });

  it("never signals a live pid that leads no group of its own", async () => {
    let pid = 0;
    const running = run("sleep", ["30"], { onSpawn: (spawned) => (pid = spawned) }).catch(
      () => undefined,
    );
    expect(signalGroup(pid, 0)).toBe(false);
    expect(isProcessAlive(pid)).toBe(true);
    process.kill(pid, "SIGKILL");
    await running;
  });
});
