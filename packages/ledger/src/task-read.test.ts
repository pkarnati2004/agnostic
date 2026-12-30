import type { Repo, Task } from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Ledger, openLedger } from "./ledger.js";

const home: Repo = {
  id: "h7k2m4pqrs",
  path: "/Users/dev/.agnostic/runs",
  kind: "home",
  name: "home",
  addedAt: "2026-12-10T11:00:00.000Z",
  status: "active",
};

const run: Task = {
  id: "b5ta2wxyzq",
  repoId: home.id,
  title: "daily",
  prompt: "Run as instructed.",
  profileId: "claude-code:default:native",
  worktreePath: null,
  branch: null,
  status: "queued",
  origin: "bot",
  baseCommit: null,
  compareId: null,
  bot: "daily",
  startedBy: null,
  createdAt: "2026-12-10T12:00:00.000Z",
  updatedAt: "2026-12-10T12:00:00.000Z",
};

const UNREAD = { origin: "bot", status: ["done", "failed"], unread: true } as const;

let ledger: Ledger;

beforeEach(() => {
  ledger = openLedger(":memory:");
  ledger.repos.insert(home);
  ledger.tasks.insert(run);
});

afterEach(() => {
  ledger.close();
});

const reads = () => ledger.events.forTask(run.id).filter((event) => event.kind === "task.read");
const unreadIds = () => ledger.tasks.list(UNREAD).map((task) => task.id);

function finish(to: Task["status"] = "done"): Task {
  ledger.tasks.setStatus(run.id, "running");
  return ledger.tasks.setStatus(run.id, to);
}

describe("markRead", () => {
  it("appends one task.read with the status, task and repo, and leaves updated_at alone", () => {
    const done = finish();
    expect(ledger.tasks.markRead(run.id)).toEqual(done);
    expect(reads()).toEqual([
      expect.objectContaining({
        kind: "task.read",
        taskId: run.id,
        repoId: home.id,
        payload: { status: "done" },
      }),
    ]);
    expect(ledger.tasks.get(run.id)?.updatedAt).toBe(done.updatedAt);
  });

  it("writes nothing the second time", () => {
    finish();
    ledger.tasks.markRead(run.id);
    const latest = ledger.events.latestId();
    ledger.tasks.markRead(run.id);
    expect(reads()).toHaveLength(1);
    expect(ledger.events.latestId()).toBe(latest);
  });

  it("refuses an id with no row", () => {
    expect(() => ledger.tasks.markRead("nosuchtask")).toThrow(
      expect.objectContaining({ code: "task-not-found" }),
    );
  });

  it("marks again once a new status makes the run unread", () => {
    finish();
    ledger.tasks.markRead(run.id);
    finish("failed");
    expect(unreadIds()).toEqual([run.id]);
    ledger.tasks.markRead(run.id);
    expect(reads().map((event) => event.payload)).toEqual([
      { status: "done" },
      { status: "failed" },
    ]);
  });
});

describe("the unread filter", () => {
  it("lists a finished run before the mark and not after", () => {
    finish();
    expect(unreadIds()).toEqual([run.id]);
    ledger.tasks.markRead(run.id);
    expect(unreadIds()).toEqual([]);
  });

  it("narrows by origin and status beside it", () => {
    finish();
    const other: Task = { ...run, id: "a3nb2wxyzq", origin: "agn", bot: null, status: "done" };
    ledger.tasks.insert(other);
    const stopped: Task = { ...run, id: "c4nb2wxyzq", status: "stopped" };
    ledger.tasks.insert(stopped);
    expect(unreadIds()).toEqual([run.id]);
    expect(ledger.tasks.list({ unread: true }).map((task) => task.id)).toHaveLength(3);
  });

  it("counts a row with no task.status event as unread until it is marked", () => {
    const born: Task = { ...run, id: "d5nb2wxyzq", status: "done" };
    ledger.tasks.insert(born);
    expect(unreadIds()).toEqual([born.id]);
    ledger.tasks.markRead(born.id);
    expect(unreadIds()).toEqual([]);
  });

  it("loses the marks when the task is deleted", () => {
    finish();
    ledger.tasks.markRead(run.id);
    ledger.tasks.delete(run.id, { removedWorktree: false });
    expect(reads()).toEqual([]);
    expect(ledger.events.after(0).map((event) => event.kind)).not.toContain("task.read");
  });

  it("filters by origin alone", () => {
    const other: Task = { ...run, id: "e6nb2wxyzq", origin: "agn", bot: null };
    ledger.tasks.insert(other);
    expect(ledger.tasks.list({ origin: "bot" }).map((task) => task.id)).toEqual([run.id]);
    expect(ledger.tasks.list({ origin: "agn" }).map((task) => task.id)).toEqual([other.id]);
  });

  it("stays read after two marks", () => {
    finish();
    ledger.tasks.markRead(run.id);
    ledger.tasks.markRead(run.id);
    expect(unreadIds()).toEqual([]);
    expect(reads()).toHaveLength(1);
  });
});
