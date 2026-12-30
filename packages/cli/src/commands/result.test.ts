import type { RunRecord, RunResultResponse, Task } from "@agnostic/core";
import { describe, expect, it } from "vitest";
import { runMain } from "../program.js";
import { createTestContext } from "../test-context.js";

const RUN: Task = {
  id: "w2n7k4vxyz",
  repoId: "h8m3k2pqrs",
  title: "daily: hello",
  prompt: "hello",
  profileId: "claude-code:default:native",
  worktreePath: null,
  branch: null,
  status: "done",
  origin: "bot",
  baseCommit: null,
  compareId: null,
  bot: "daily",
  startedBy: null,
  createdAt: "2026-12-10T10:00:00.000Z",
  updatedAt: "2026-12-10T10:00:00.000Z",
};

const RECORD: RunRecord = {
  taskId: RUN.id,
  bot: "daily",
  status: "done",
  needed: [],
  failure: null,
  exitCode: 0,
  sessionId: null,
  startedAt: "2026-12-10T10:00:00.000Z",
  endedAt: "2026-12-10T10:01:00.000Z",
};

/** The fake daemon logs every call, so a test can check that the read follows the print. */
function cli(response: RunResultResponse) {
  const calls: string[] = [];
  const test = createTestContext({
    client: {
      runResult: (id) => {
        calls.push(`runResult ${id}`);
        return Promise.resolve(response);
      },
      markRead: (id) => {
        calls.push(`markRead ${id}`);
        return Promise.resolve({ task: response.task });
      },
    },
  });
  const run = (...args: string[]) => runMain(["node", "agn", ...args, "result", "w2n"], test.ctx);
  return { ...test, calls, run };
}

describe("agn result", () => {
  it("prints result.md as written, then marks the run read", async () => {
    const test = cli({ task: RUN, record: RECORD, result: "All green.\n\nTwo files changed.\n" });
    expect(await test.run()).toBe(0);
    expect(test.out).toEqual(["All green.\n\nTwo files changed."]);
    expect(test.calls).toEqual(["runResult w2n", `markRead ${RUN.id}`]);
  });

  it("prints a blocked run's result and marks nothing: it leaves the queue when it ends", async () => {
    const waiting = { ...RUN, status: "waiting" as const };
    const record = { ...RECORD, status: "waiting" as const, needed: ["Bash"] };
    const test = cli({ task: waiting, record, result: "I need Bash." });
    expect(await test.run()).toBe(0);
    expect(test.out).toEqual(["I need Bash."]);
    expect(test.calls).toEqual(["runResult w2n"]);
  });

  it("is result-missing naming how the run ended, and marks nothing, when there is no result", async () => {
    const failed = { ...RUN, status: "failed" as const };
    const record = { ...RECORD, status: "failed" as const, failure: "timeout" as const };
    const test = cli({ task: failed, record, result: null });
    expect(await test.run()).toBe(1);
    expect(test.out).toEqual([]);
    expect(test.err).toEqual([
      `agn: no result.md for ${RUN.id}: the run ended failed (timeout)`,
      `  hint: Run agn queue done ${RUN.id} to take it off the queue.`,
    ]);
    expect(test.calls).toEqual(["runResult w2n"]);
  });

  it("is result-missing for an attached run, which has no record", async () => {
    const test = cli({ task: RUN, record: null, result: null });
    expect(await test.run()).toBe(1);
    expect(test.err[0]).toBe(
      `agn: no result.md for ${RUN.id}: an attached run writes no result.md`,
    );
    expect(test.calls).toEqual(["runResult w2n"]);
  });

  it("prints the response with --json, nulls included, and exits 0", async () => {
    const response = { task: RUN, record: null, result: null };
    const test = cli(response);
    expect(await test.run("--json")).toBe(0);
    expect(JSON.parse(test.out.join("\n"))).toEqual(response);
    expect(test.calls).toEqual(["runResult w2n"]);
  });

  it("marks a printed result read with --json too", async () => {
    const response = { task: RUN, record: RECORD, result: "done" };
    const test = cli(response);
    expect(await test.run("--json")).toBe(0);
    expect(JSON.parse(test.out.join("\n"))).toEqual(response);
    expect(test.calls).toEqual(["runResult w2n", `markRead ${RUN.id}`]);
  });
});
