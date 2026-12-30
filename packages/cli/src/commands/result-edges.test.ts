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
  status: "waiting",
  needed: ["Bash"],
  failure: null,
  exitCode: null,
  sessionId: null,
  startedAt: "2026-12-10T10:00:00.000Z",
  endedAt: "2026-12-10T10:01:00.000Z",
};

function cli(response: RunResultResponse) {
  const calls: string[] = [];
  const test = createTestContext({
    client: {
      runResult: () => Promise.resolve(response),
      markRead: (id) => {
        calls.push(`markRead ${id}`);
        return Promise.resolve({ task: response.task });
      },
    },
  });
  const run = (...args: string[]) => runMain(["node", "agn", ...args, "result", "w2n"], test.ctx);
  return { ...test, calls, run };
}

describe("agn result edges", () => {
  it("prints a file with no trailing newline as one line", async () => {
    const test = cli({ task: RUN, record: null, result: "no newline" });
    expect(await test.run()).toBe(0);
    expect(test.out).toEqual(["no newline"]);
  });

  it("strips only the last newline of a file that ends with two", async () => {
    const test = cli({ task: RUN, record: null, result: "text\n\n" });
    expect(await test.run()).toBe(0);
    expect(test.out).toEqual(["text\n"]);
  });

  it("exits 1 and posts no read for a waiting task with no result.md", async () => {
    const waiting = { ...RUN, status: "waiting" as const };
    const test = cli({ task: waiting, record: RECORD, result: null });
    expect(await test.run()).toBe(1);
    expect(test.out).toEqual([]);
    expect(test.err).toEqual([
      `agn: no result.md for ${RUN.id}: the run is waiting`,
      `  hint: Run agn status ${RUN.id} to see where the run is.`,
    ]);
    expect(test.calls).toEqual([]);
  });

  it("prints --json with the task, record and result keys, and marks the run read", async () => {
    const response = { task: RUN, record: { ...RECORD, status: "done" as const }, result: "ok\n" };
    const test = cli(response);
    expect(await test.run("--json")).toBe(0);
    const parsed: unknown = JSON.parse(test.out.join("\n"));
    expect(parsed).toEqual(response);
    expect(Object.keys(parsed as object)).toEqual(["task", "record", "result"]);
    expect(test.calls).toEqual([`markRead ${RUN.id}`]);
  });

  it("prints --json for a waiting run with no result.md as answered, exits 0 and posts no read", async () => {
    // Pick 5: --json prints the response, nulls included, exit 0; result-missing is the text form's.
    const response = { task: { ...RUN, status: "waiting" as const }, record: RECORD, result: null };
    const test = cli(response);
    expect(await test.run("--json")).toBe(0);
    expect(JSON.parse(test.out.join("\n"))).toEqual(response);
    expect(test.err).toEqual([]);
    expect(test.calls).toEqual([]);
  });
});
