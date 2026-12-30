import { DaemonApiError, type QueueRow, type TaskListRow } from "@agnostic/core";
import { describe, expect, it } from "vitest";
import { createProgram, runMain } from "../program.js";
import { queueDetail, queueTable } from "../queue-lines.js";
import { createTestContext } from "../test-context.js";
import { queueCommand } from "./queue.js";

function task(id: string, over: Partial<TaskListRow> = {}): TaskListRow {
  return {
    id,
    repoId: "h8m3k2pqrs",
    title: "t",
    prompt: "p",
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

describe("queueDetail edges", () => {
  it("lists one refused tool without a separator", () => {
    const row: QueueRow = { kind: "blocked", task: task("b1"), needed: ["Bash"] };
    expect(queueDetail(row)).toBe("needs Bash");
  });

  it("prints a failed run's failure when there is one and plain failed when there is none", () => {
    const failed = task("f1", { status: "failed" });
    expect(queueDetail({ kind: "result", task: failed, failure: "timeout", hasResult: true })).toBe(
      "failed: timeout",
    );
    expect(queueDetail({ kind: "result", task: failed, failure: null, hasResult: true })).toBe(
      "failed",
    );
  });

  it("shows a failed run as failed whether or not a result.md exists", () => {
    const failed = task("f1", { status: "failed" });
    expect(queueDetail({ kind: "result", task: failed, failure: null, hasResult: false })).toBe(
      "failed",
    );
  });

  it("shows a done run without a result.md as -", () => {
    const row: QueueRow = { kind: "result", task: task("r1"), failure: null, hasResult: false };
    expect(queueDetail(row)).toBe("-");
  });
});

describe("queueTable", () => {
  it("has the exact header text and a - bot for a task that is not a bot run", () => {
    const row: QueueRow = {
      kind: "question",
      task: task("q1", { origin: "agn", bot: null, status: "waiting" }),
    };
    expect(queueTable([row])).toEqual([
      "id  kind      bot  title  detail",
      "q1  question  -    t      -",
    ]);
  });

  it("keeps the order the daemon sent, even when ids and times are not sorted", () => {
    const rows: QueueRow[] = ["z9", "a1", "m5"].map((id, index) => ({
      kind: "result",
      task: task(id, { updatedAt: `2026-12-10T10:0${3 - index}:00.000Z` }),
      failure: null,
      hasResult: true,
    }));
    const ids = queueTable(rows)
      .slice(1)
      .map((line) => line.split(" ")[0]);
    expect(ids).toEqual(["z9", "a1", "m5"]);
  });

  it("renders a blocked row with no tools as - in the detail column", () => {
    const row: QueueRow = { kind: "blocked", task: task("b1", { status: "waiting" }), needed: [] };
    expect(queueTable([row])[1]).toBe("b1  blocked  daily  t      -");
  });

  it("says nothing needs you for no rows", () => {
    expect(queueTable([])).toEqual(["nothing needs you"]);
  });
});

describe("agn queue output", () => {
  it("prints --json as the response verbatim, indented two spaces", async () => {
    const response = { rows: [], cursor: 3 };
    const test = createTestContext({ client: { queue: () => Promise.resolve(response) } });
    test.ctx.json = true;
    await queueCommand(test.ctx).parseAsync([], { from: "user" });
    expect(test.out.join("\n")).toBe(JSON.stringify(response, null, 2));
  });

  it("prints the daemon's message then hint and exits 1 for an unknown id", async () => {
    const test = createTestContext({
      client: {
        markRead: () =>
          Promise.reject(
            new DaemonApiError("no task matches nope", {
              code: "task-not-found",
              status: 404,
              hint: "Run agn status to list tasks.",
            }),
          ),
      },
    });
    expect(await runMain(["node", "agn", "queue", "done", "nope"], test.ctx)).toBe(1);
    expect(test.out).toEqual([]);
    expect(test.err).toEqual([
      "agn: no task matches nope",
      "  hint: Run agn status to list tasks.",
    ]);
  });
});

describe("program", () => {
  it("registers queue and result right after status", () => {
    const names = createProgram(createTestContext().ctx, "0.0.0").commands.map((c) => c.name());
    const at = names.indexOf("status");
    expect(at).toBeGreaterThanOrEqual(0);
    expect(names.slice(at + 1, at + 3)).toEqual(["queue", "result"]);
  });
});
