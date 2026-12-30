import type {
  ConfigResponse,
  Event,
  QueueResponse,
  QueueRow,
  Task,
  TaskListRow,
} from "@agnostic/core";
import { describe, expect, it, vi } from "vitest";
import { createQueueNotifier, type NotifierDeps, noticeFor } from "./queue-notify.js";

function task(id: string, over: Partial<Task> = {}): TaskListRow {
  return {
    id,
    repoId: "h8m3k2pqrs",
    title: `run ${id}`,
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

const done = (id: string): QueueRow => ({
  kind: "result",
  task: task(id),
  failure: null,
  hasResult: true,
});
const failed = (id: string): QueueRow => ({
  kind: "result",
  task: task(id, { status: "failed" }),
  failure: "exit",
  hasResult: false,
});
const blocked = (id: string, needed = ["Bash"]): QueueRow => ({
  kind: "blocked",
  task: task(id, { status: "waiting" }),
  needed,
});
const question = (id: string): QueueRow => ({
  kind: "question",
  task: task(id, { status: "waiting", origin: "agn", bot: null }),
});

function event(id: number, kind: "task.status" | "task.read" | "task.deleted" | "usage.recorded") {
  return { id, kind, ts: "2026-12-10T10:00:00.000Z", taskId: "r1", payload: {} } as Event;
}

/**
 * `reads[0]` answers the seed read and each later entry one re-read; an Error entry rejects. The
 * feed yields `events`, then waits for the abort the way the real one does.
 */
function harness(opts: {
  reads: (QueueRow[] | Error)[];
  events: Event[];
  queueOn?: (boolean | Error)[];
}) {
  const controller = new AbortController();
  const switches = [...(opts.queueOn ?? [true])];
  let drained: () => void = () => undefined;
  const fed = new Promise<void>((resolve) => {
    drained = resolve;
  });
  const queue = vi.fn(async (): Promise<QueueResponse> => {
    const next = opts.reads.shift();
    if (next === undefined) {
      throw new Error("no more scripted reads");
    }
    if (next instanceof Error) {
      throw next;
    }
    return { rows: next, cursor: 10 };
  });
  const config = vi.fn(async () => {
    const queueOn = switches.length > 1 ? switches.shift() : switches[0];
    if (queueOn instanceof Error) {
      throw queueOn;
    }
    return { config: { notifications: { queue: queueOn } }, file: "/x" } as ConfigResponse;
  });
  const events = vi.fn(async function* (_after: number, signal: AbortSignal) {
    yield* opts.events;
    drained();
    if (!signal.aborted) {
      await new Promise((resolve) => signal.addEventListener("abort", resolve));
    }
  });
  const notify = vi.fn();
  const lines: string[] = [];
  const deps: NotifierDeps = {
    client: { queue, config, events },
    notify,
    onClick: vi.fn(),
    log: (line) => lines.push(line),
    signal: controller.signal,
  };
  const run = async () => {
    const done = createQueueNotifier(deps);
    await fed;
    controller.abort();
    await done;
  };
  const bodies = () => notify.mock.calls.map(([notice]) => notice.body);
  return { deps, run, notify, bodies, queue, config, events, lines, controller };
}

describe("noticeFor", () => {
  it("words each kind the way agn queue and the sidebar do", () => {
    expect(noticeFor(question("q1"))).toEqual({
      title: "agnostic",
      body: "run q1 is waiting for an answer",
    });
    expect(noticeFor(blocked("b1", ["Bash", "Write"])).body).toBe("run b1 needs Bash, Write");
    expect(noticeFor(blocked("b2", [])).body).toBe("run b2 needs a refused tool");
    expect(noticeFor(done("r1")).body).toBe("run r1 finished");
    expect(noticeFor(failed("f1")).body).toBe("run f1 failed");
    const unwritten: QueueRow = {
      kind: "result",
      task: task("r2"),
      failure: null,
      hasResult: false,
    };
    expect(noticeFor(unwritten).body).toBe("run r2 finished");
  });
});

describe("createQueueNotifier", () => {
  it("notifies nothing for the rows present at the seed read and follows from its cursor", async () => {
    const h = harness({ reads: [[done("r1"), blocked("b1")]], events: [] });
    await h.run();
    expect(h.notify).not.toHaveBeenCalled();
    expect(h.events).toHaveBeenCalledWith(10, h.deps.signal);
  });

  it("notifies once per new row, with the body for its kind", async () => {
    const h = harness({
      reads: [
        [],
        [done("r1")],
        [done("r1"), blocked("b1")],
        [done("r1"), blocked("b1"), question("q1")],
      ],
      events: [event(11, "task.status"), event(12, "task.status"), event(13, "task.status")],
    });
    await h.run();
    expect(h.bodies()).toEqual([
      "run r1 finished",
      "run b1 needs Bash",
      "run q1 is waiting for an answer",
    ]);
    expect(h.notify.mock.calls[0]?.[0].title).toBe("agnostic");
  });

  it("notifies a failed result as failed", async () => {
    const h = harness({ reads: [[], [failed("f1")]], events: [event(11, "task.status")] });
    await h.run();
    expect(h.bodies()).toEqual(["run f1 failed"]);
  });

  it("does not notify the same row again on the next re-read", async () => {
    const h = harness({
      reads: [[], [done("r1")], [done("r1")]],
      events: [event(11, "task.status"), event(12, "task.deleted")],
    });
    await h.run();
    expect(h.bodies()).toEqual(["run r1 finished"]);
  });

  it("notifies a row again when it left and came back", async () => {
    const h = harness({
      reads: [[], [done("r1")], [], [done("r1")]],
      events: [event(11, "task.status"), event(12, "task.read"), event(13, "task.status")],
    });
    await h.run();
    expect(h.bodies()).toEqual(["run r1 finished", "run r1 finished"]);
  });

  it("re-reads only on task.status, task.read and task.deleted", async () => {
    const h = harness({ reads: [[]], events: [event(11, "usage.recorded")] });
    await h.run();
    expect(h.queue).toHaveBeenCalledTimes(1);
  });

  it("notifies nothing while the switch is off, and reads it again for the next new row", async () => {
    const h = harness({
      reads: [[], [done("r1")], [done("r1"), done("r2")]],
      events: [event(11, "task.status"), event(12, "task.status")],
      queueOn: [false, true],
    });
    await h.run();
    expect(h.queue).toHaveBeenCalledTimes(3);
    expect(h.config).toHaveBeenCalledTimes(2);
    expect(h.bodies()).toEqual(["run r2 finished"]);
  });

  it("offers the rows again after a failed config read, and notifies when it answers", async () => {
    const h = harness({
      reads: [[], [done("r1")], [done("r1")]],
      events: [event(11, "task.status"), event(12, "task.status")],
      queueOn: [new Error("agnd busy"), true],
    });
    await h.run();
    expect(h.lines.join("\n")).toContain("GET /config failed: agnd busy");
    expect(h.bodies()).toEqual(["run r1 finished"]);
  });

  it("posts nothing when the signal aborts during the config read", async () => {
    const h = harness({ reads: [[], [done("r1")]], events: [event(11, "task.status")] });
    h.deps.client.config = async () => {
      h.controller.abort();
      return { config: { notifications: { queue: true } }, file: "/x" } as ConfigResponse;
    };
    await h.run();
    expect(h.notify).not.toHaveBeenCalled();
  });

  it("logs a failed re-read and keeps following", async () => {
    const h = harness({
      reads: [[], new Error("connect ECONNREFUSED"), [done("r1")]],
      events: [event(11, "task.status"), event(12, "task.status")],
    });
    await h.run();
    expect(h.lines.join("\n")).toContain("GET /queue failed: connect ECONNREFUSED");
    expect(h.bodies()).toEqual(["run r1 finished"]);
  });

  it("logs and ends when the feed throws, without rejecting", async () => {
    const h = harness({ reads: [[]], events: [] });
    h.deps.client.events = async function* () {
      yield* [];
      throw new Error("401 token refused");
    };
    await expect(createQueueNotifier(h.deps)).resolves.toBeUndefined();
    expect(h.lines.join("\n")).toContain("queue notifications stopped: 401 token refused");
  });

  it("rejects when the seed read fails", async () => {
    const h = harness({ reads: [new Error("connect ECONNREFUSED")], events: [] });
    await expect(createQueueNotifier(h.deps)).rejects.toThrow("ECONNREFUSED");
  });

  it("ends when the signal aborts", async () => {
    const h = harness({ reads: [[]], events: [] });
    await expect(h.run()).resolves.toBeUndefined();
  });
});
