import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { isProcessAlive, newId, type RunRecord, run } from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { writeRunFiles } from "./run-files.js";
import { waitFor } from "./test-daemon.js";
import { BOT_HARNESS, createOrphanFixture, type OrphanFixture } from "./test-orphan.js";

/** `endProcess`'s grace between SIGTERM and SIGKILL. */
const GRACE_MS = 5_000;

let fx: OrphanFixture;

beforeEach(async () => {
  fx = await createOrphanFixture();
});

afterEach(() => fx.close());

describe("the orphan sweep and a closed row that kept its pid", () => {
  it("ends the group, clears the pid and records the stop, leaving the status alone", async () => {
    const id = newId();
    const pid = await fx.orphan(BOT_HARNESS, {
      BOT_LOG: fx.botLog,
      BOT_SLEEP: "30",
      AGN_TASK_ID: id,
    });
    const task = await fx.runningRow(pid);
    // A stop whose runner never read the exit: the row closed, the record still running.
    fx.daemon.ledger.tasks.setStatus(task.id, "failed");

    await fx.sweep();

    const row = fx.daemon.ledger.tasks.get(task.id);
    expect(row?.status).toBe("failed");
    expect(row?.session?.pid).toBeNull();
    expect(await fx.record(task.id)).toMatchObject({ status: "stopped", failure: null });
    await waitFor(`pid ${pid} to be gone`, () => !isProcessAlive(pid));
  });

  it("keeps the ending a runner wrote before the daemon died", async () => {
    const task = await fx.runningRow(await fx.orphan("sleep", {}));
    const done: RunRecord = {
      ...(await fx.record(task.id)),
      status: "done",
      endedAt: "2026-12-10T00:00:00.000Z",
    };
    await writeRunFiles(fx.daemon.paths, task.id, done, null);
    fx.daemon.ledger.tasks.setStatus(task.id, "done");

    await fx.sweep();

    expect(await fx.record(task.id)).toEqual(done);
    expect(fx.daemon.ledger.tasks.get(task.id)?.session?.pid).toBeNull();
  });
});

describe("the orphan sweep and a pid that leads no group", () => {
  it("settles the row without signalling a harness agn did not start", async () => {
    // Same program, but in the test's own group: what a user's own session in tmux looks like.
    const pid = await fx.orphan(BOT_HARNESS, { BOT_SLEEP: "30" }, false);
    const task = await fx.runningRow(pid);

    await fx.sweep();

    expect(fx.daemon.ledger.tasks.get(task.id)?.status).toBe("stopped");
    expect(await fx.record(task.id)).toMatchObject({ status: "stopped", failure: null });
    expect(isProcessAlive(pid)).toBe(true);
    expect(await fx.daemon.readLog()).toContain("not-a-group-leader");
  });

  // BSD `script` runs the harness on a terminal of its own: a job's group, as a shell in tmux makes.
  it.skipIf(process.platform !== "darwin")(
    "settles the row without signalling a group leader that has a terminal",
    async () => {
      const id = newId();
      const env = { BOT_LOG: fx.botLog, BOT_SLEEP: "30", AGN_TASK_ID: id };
      // `script` refuses node's socket stdio, so its streams are files.
      const onTerminal = 'exec script -q /dev/null "$0" < /dev/null > /dev/null 2>&1';
      run("sh", ["-c", onTerminal, BOT_HARNESS], { env }).catch(() => undefined);
      let pid = 0;
      await waitFor("the harness to start on its terminal", async () => {
        pid = Number(await readFile(join(fx.botLog, id, "pid.txt"), "utf8").catch(() => ""));
        return pid > 0;
      });
      fx.adopt(pid);
      const task = await fx.runningRow(pid);

      await fx.sweep();

      expect(fx.daemon.ledger.tasks.get(task.id)?.status).toBe("stopped");
      expect(isProcessAlive(pid)).toBe(true);
      expect(await fx.daemon.readLog()).toContain("not-a-group-leader");
    },
  );
});

describe("the orphan sweep's timing", () => {
  it("ends two groups that ignore SIGTERM within one grace period", async () => {
    const env = { BOT_IGNORE_TERM: "30" };
    const first = await fx.runningRow(await fx.orphan(BOT_HARNESS, env));
    const second = await fx.runningRow(await fx.orphan(BOT_HARNESS, env));

    const began = Date.now();
    await fx.sweep();

    // In sequence, each group would hold the sweep for the whole grace period.
    expect(Date.now() - began).toBeLessThan(GRACE_MS * 2 - 1_000);
    expect(fx.daemon.ledger.tasks.get(first.id)?.status).toBe("stopped");
    expect(fx.daemon.ledger.tasks.get(second.id)?.status).toBe("stopped");
  }, 20_000);
});
