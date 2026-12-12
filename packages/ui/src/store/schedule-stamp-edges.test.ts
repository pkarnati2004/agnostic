import { describe, expect, it } from "vitest";
import { apply, event, loaded, REPO, TASK } from "./workspace-state-fixture";

describe("scheduleStamp stays put for what is not a schedule", () => {
  const start = loaded().scheduleStamp;
  const others = [
    event(13, "usage.recorded", { tokens: 10, costUsd: null, source: "transcript" }),
    event(13, "task.created", { task: { ...TASK, id: "task2" } }),
    event(13, "task.deleted", { removedWorktree: false }),
    event(13, "repo.updated", { repo: { ...REPO, status: "archived" } }),
  ];

  for (const one of others) {
    it(one.kind, () => {
      expect(apply(loaded(), one).scheduleStamp).toBe(start);
    });
  }

  it("does not move for an event behind the cursor, whatever its kind", () => {
    const behind = event(12, "schedule.fired", { scheduleId: "sch1", bot: "daily", via: "timer" });
    expect(apply(loaded(), behind).scheduleStamp).toBe(start);
  });

  it("counts two new schedule events as two moves", () => {
    const fired = event(13, "schedule.fired", { scheduleId: "sch1", bot: "daily", via: "timer" });
    const next = { ...fired, id: 14 };
    expect(apply(loaded(), fired, next).scheduleStamp).toBe(start + 2);
  });
});
