import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isProcessAlive, newId, signalGroup } from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { waitFor } from "./test-daemon.js";
import { BOT_HARNESS, createOrphanFixture, type OrphanFixture } from "./test-orphan.js";

let fx: OrphanFixture;

beforeEach(async () => {
  fx = await createOrphanFixture();
});

afterEach(() => fx.close());

describe("the orphan sweep at daemon start", () => {
  it("ends a harness nobody tracks, with the tool processes in its group", async () => {
    const id = newId();
    const env = { BOT_LOG: fx.botLog, BOT_SLEEP: "30", BOT_CHILD: "30", AGN_TASK_ID: id };
    const pid = await fx.orphan(BOT_HARNESS, env);
    let child = 0;
    await waitFor("the tool process to start", async () => {
      child = Number(await readFile(join(fx.botLog, id, "child.txt"), "utf8").catch(() => ""));
      return child > 0;
    });
    const task = await fx.runningRow(pid);

    await fx.sweep();

    expect(fx.daemon.ledger.tasks.get(task.id)).toMatchObject({ status: "stopped" });
    expect(fx.daemon.ledger.tasks.get(task.id)?.session?.pid).toBeNull();
    const ended = await fx.record(task.id);
    expect(ended).toMatchObject({ status: "stopped", failure: null, exitCode: null });
    expect(ended.endedAt).not.toBeNull();
    await waitFor(`pid ${pid} to be gone`, () => !isProcessAlive(pid));
    await waitFor(`pid ${child} to be gone`, () => !isProcessAlive(child));
    expect(await fx.daemon.readLog()).toContain("unattended run stopped");
  });

  it("stops the row without signalling a pid that now runs another program", async () => {
    const pid = await fx.orphan("sleep", {});
    const task = await fx.runningRow(pid);

    await fx.sweep();

    expect(fx.daemon.ledger.tasks.get(task.id)?.status).toBe("stopped");
    expect(await fx.record(task.id)).toMatchObject({ status: "stopped", failure: null });
    expect(isProcessAlive(pid)).toBe(true);
  });

  it("stops the row and its record when the pid has gone", async () => {
    const pid = await fx.orphan("sleep", {});
    signalGroup(pid, "SIGKILL");
    await waitFor(`pid ${pid} to be gone`, () => !isProcessAlive(pid));
    const task = await fx.runningRow(pid);

    await fx.sweep();

    expect(fx.daemon.ledger.tasks.get(task.id)?.status).toBe("stopped");
    expect(await fx.record(task.id)).toMatchObject({ status: "stopped", failure: null });
  });

  it("leaves an --attach run alone: it has a tmux session and is not an unattended orphan", async () => {
    const pid = await fx.orphan("sleep", {});
    const task = await fx.runningRow(pid, "agn-attached");

    await fx.sweep();

    expect(fx.daemon.ledger.tasks.get(task.id)?.status).toBe("running");
    expect(await fx.record(task.id)).toMatchObject({ status: "running", endedAt: null });
    expect(isProcessAlive(pid)).toBe(true);
  });

  it("logs one line for each orphan it stops", async () => {
    const first = await fx.runningRow(await fx.orphan("sleep", {}));
    const second = await fx.runningRow(await fx.orphan("sleep", {}));

    await fx.sweep();

    const lines = (await fx.daemon.readLog())
      .split("\n")
      .filter((line) => line.includes("unattended run stopped"));
    expect(lines).toHaveLength(2);
    expect(lines.some((line) => line.includes(first.id))).toBe(true);
    expect(lines.some((line) => line.includes(second.id))).toBe(true);
  });

  it("stops the row and logs it when run.json cannot be read", async () => {
    const task = await fx.runningRow(await fx.orphan("sleep", {}));
    await writeFile(join(fx.daemon.paths.runs, task.id, "run.json"), "{ not json", "utf8");

    await fx.sweep();

    expect(fx.daemon.ledger.tasks.get(task.id)?.status).toBe("stopped");
    expect(await fx.daemon.readLog()).toContain("run record not rewritten");
  });
});
