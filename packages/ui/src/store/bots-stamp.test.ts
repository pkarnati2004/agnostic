import { describe, expect, it } from "vitest";
import { workspaceReducer } from "./workspace-state";
import { apply, event, loaded, REPO, ROW, TASK } from "./workspace-state-fixture";

describe("botsStamp", () => {
  it("moves with each snapshot", () => {
    const first = loaded();
    const again = workspaceReducer(first, {
      type: "loaded",
      repos: [REPO],
      tasks: [ROW],
      cursor: 9,
    });
    expect(again.botsStamp).toBe(first.botsStamp + 1);
  });

  it("moves on a run starting, changing status, or being deleted", () => {
    const start = loaded().botsStamp;
    const created = event(14, "task.created", { task: { ...TASK, id: "task2" } });
    const status = event(15, "task.status", { from: "running", to: "done" });
    const deleted = event(16, "task.deleted", { removedWorktree: false });
    expect(apply(loaded(), created).botsStamp).toBe(start + 1);
    expect(apply(loaded(), status).botsStamp).toBe(start + 1);
    expect(apply(loaded(), deleted).botsStamp).toBe(start + 1);
  });

  it("stays put for usage, a fired schedule, and an event behind the cursor", () => {
    const start = loaded().botsStamp;
    const usage = event(14, "usage.recorded", { tokens: 10, costUsd: null, source: "transcript" });
    const fired = event(15, "schedule.fired", { scheduleId: "sch1", bot: "daily", via: "timer" });
    const old = event(11, "task.status", { from: "running", to: "done" });
    expect(apply(loaded(), usage).botsStamp).toBe(start);
    expect(apply(loaded(), fired).botsStamp).toBe(start);
    expect(apply(loaded(), old).botsStamp).toBe(start);
  });
});
