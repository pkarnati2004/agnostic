import { DaemonApiError, type QueueRow, type Task, type TaskListRow } from "@agnostic/core";
import { describe, expect, it } from "vitest";
import { runMain } from "../program.js";
import { queueDetail } from "../queue-lines.js";
import { createTestContext } from "../test-context.js";
import { queueCommand } from "./queue.js";

function task(id: string, over: Partial<Task> = {}): TaskListRow {
  return {
    id,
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
    worktreePresent: false,
    ...over,
  };
}

const QUESTION: QueueRow = {
  kind: "question",
  task: task("q1n7k4vxyz", { status: "waiting", origin: "agn", bot: null, title: "add a flag" }),
};
const BLOCKED: QueueRow = {
  kind: "blocked",
  task: task("b2n7k4vxyz", { status: "waiting" }),
  needed: ["Bash", "Write"],
};
const READY: QueueRow = {
  kind: "result",
  task: task("r3n7k4vxyz"),
  failure: null,
  hasResult: true,
};
const FAILED: QueueRow = {
  kind: "result",
  task: task("f4n7k4vxyz", { status: "failed" }),
  failure: "timeout",
  hasResult: false,
};

function cli(rows: QueueRow[]) {
  const marked: string[] = [];
  const test = createTestContext({
    client: {
      queue: () => Promise.resolve({ rows, cursor: 9 }),
      markRead: (id) => {
        marked.push(id);
        return Promise.resolve({ task: task(`${id}full`) });
      },
    },
  });
  const parse = (args: string[]) => queueCommand(test.ctx).parseAsync(args, { from: "user" });
  return { ...test, marked, parse };
}

describe("agn queue", () => {
  it("prints the header and one line per row in the order sent", async () => {
    const test = cli([QUESTION, BLOCKED, READY, FAILED]);
    await test.parse([]);
    expect(test.out).toEqual([
      "id          kind      bot    title         detail",
      "q1n7k4vxyz  question  -      add a flag    -",
      "b2n7k4vxyz  blocked   daily  daily: hello  needs Bash, Write",
      "r3n7k4vxyz  result    daily  daily: hello  result ready",
      "f4n7k4vxyz  result    daily  daily: hello  failed: timeout",
    ]);
  });

  it("says nothing needs you when the queue is empty", async () => {
    const test = cli([]);
    await test.parse([]);
    expect(test.out).toEqual(["nothing needs you"]);
  });

  it("prints the response with --json", async () => {
    const test = cli([BLOCKED]);
    test.ctx.json = true;
    await test.parse([]);
    expect(JSON.parse(test.out.join("\n"))).toEqual({ rows: [BLOCKED], cursor: 9 });
  });
});

describe("agn queue done", () => {
  it("marks the run read and prints the full id", async () => {
    const test = cli([]);
    await test.parse(["done", "r3n"]);
    expect(test.marked).toEqual(["r3n"]);
    expect(test.out).toEqual(["done r3nfull"]);
  });

  it("prints the response with --json", async () => {
    const test = cli([]);
    test.ctx.json = true;
    await test.parse(["done", "r3n7k4vxyz"]);
    expect(JSON.parse(test.out.join("\n"))).toEqual({ task: task("r3n7k4vxyzfull") });
  });

  it("prints the daemon's refusal as message then hint and exits 1", async () => {
    const hint = "Run agn resume b2n7k4vxyz to answer it; it leaves the queue when it ends.";
    const test = createTestContext({
      client: {
        markRead: () =>
          Promise.reject(
            new DaemonApiError("b2n7k4vxyz is waiting", {
              code: "run-not-finished",
              status: 409,
              hint,
            }),
          ),
      },
    });
    expect(await runMain(["node", "agn", "queue", "done", "b2n7k4vxyz"], test.ctx)).toBe(1);
    expect(test.err).toEqual(["agn: b2n7k4vxyz is waiting", `  hint: ${hint}`]);
  });

  it("is a usage error without an id", async () => {
    const test = cli([]);
    expect(await runMain(["node", "agn", "queue", "done"], test.ctx)).toBe(2);
    expect(test.marked).toEqual([]);
  });
});

describe("queueDetail", () => {
  it("names the refused tools, or nothing when the run's record could not be read", () => {
    expect(queueDetail(BLOCKED)).toBe("needs Bash, Write");
    expect(queueDetail({ ...BLOCKED, needed: [] })).toBe("-");
  });

  it("says how a result ended", () => {
    expect(queueDetail(READY)).toBe("result ready");
    expect(queueDetail(FAILED)).toBe("failed: timeout");
    expect(queueDetail({ ...FAILED, failure: null })).toBe("failed");
    expect(queueDetail({ ...READY, hasResult: false })).toBe("-");
  });

  it("has nothing to add to a question", () => {
    expect(queueDetail(QUESTION)).toBe("-");
  });
});
