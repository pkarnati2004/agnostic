import { describe, expect, it } from "vitest";
import { workspaceReducer } from "./workspace-state";
import { apply, event, loaded, REPO, ROW, TASK } from "./workspace-state-fixture";

describe("queueStamp", () => {
  const status = event(13, "task.status", { from: "running", to: "done" });

  it("moves with each snapshot, so a Retry reads the queue again", () => {
    const first = loaded();
    const again = workspaceReducer(first, {
      type: "loaded",
      repos: [REPO],
      tasks: [ROW],
      cursor: 9,
    });
    expect(again.queueStamp).toBe(first.queueStamp + 1);
  });

  it("moves on every kind that can add a row to the queue or take one away", () => {
    const start = loaded().queueStamp;
    const created = event(14, "task.created", { task: { ...TASK, id: "task2" } });
    const read = event(15, "task.read", { status: "done" });
    const deleted = event(16, "task.deleted", { removedWorktree: false });
    const closed = event(17, "repo.updated", { repo: { ...REPO, status: "archived" } });
    expect(apply(loaded(), status).queueStamp).toBe(start + 1);
    expect(apply(loaded(), created).queueStamp).toBe(start + 1);
    expect(apply(loaded(), read).queueStamp).toBe(start + 1);
    expect(apply(loaded(), deleted).queueStamp).toBe(start + 1);
    expect(apply(loaded(), closed).queueStamp).toBe(start + 1);
  });

  it("stays put for a queue event older than the cursor", () => {
    const old = event(11, "task.status", { from: "running", to: "done" });
    expect(apply(loaded(), old).queueStamp).toBe(loaded().queueStamp);
  });

  it("stays put for usage, and for an event the page has applied already", () => {
    const usage = event(14, "usage.recorded", { tokens: 10, costUsd: null, source: "transcript" });
    expect(apply(loaded(), usage).queueStamp).toBe(loaded().queueStamp);
    expect(apply(loaded(), status, status).queueStamp).toBe(loaded().queueStamp + 1);
  });
});
