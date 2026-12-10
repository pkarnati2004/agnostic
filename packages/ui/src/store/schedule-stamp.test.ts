import type { Event, ScheduleRow } from "@agnostic/core";
import { describe, expect, it } from "vitest";
import { scheduleRow } from "../schedules/schedule-fixture";
import { workspaceReducer } from "./workspace-state";
import { apply, event, loaded, REPO, ROW } from "./workspace-state-fixture";

const ROW_OF: Omit<ScheduleRow, "problem"> = (({ problem: _, ...rest }) => rest)(scheduleRow());

const SCHEDULE_EVENTS: Event[] = [
  event(13, "schedule.created", { schedule: ROW_OF }),
  event(13, "schedule.paused", { schedule: ROW_OF }),
  event(13, "schedule.resumed", { schedule: ROW_OF }),
  event(13, "schedule.removed", { schedule: ROW_OF }),
  event(13, "schedule.fired", { scheduleId: "sch1", bot: "daily", via: "timer" }),
  event(13, "schedule.skipped", {
    scheduleId: "sch1",
    bot: "daily",
    reason: "run-open",
    code: null,
    message: "a run is open",
    taskId: null,
  }),
  event(13, "schedule.missed", {
    scheduleId: "sch1",
    bot: "daily",
    dueAt: "2026-12-10T08:30:00.000Z",
    caughtUp: false,
  }),
];

describe("scheduleStamp", () => {
  it("moves with each snapshot", () => {
    const first = loaded();
    const again = workspaceReducer(first, {
      type: "loaded",
      repos: [REPO],
      tasks: [ROW],
      cursor: 9,
    });
    expect(again.scheduleStamp).toBe(first.scheduleStamp + 1);
  });

  it("moves on each of the seven schedule kinds past the cursor", () => {
    const start = loaded().scheduleStamp;
    for (const one of SCHEDULE_EVENTS) {
      expect(apply(loaded(), one).scheduleStamp, one.kind).toBe(start + 1);
    }
  });

  it("stays put for a replayed schedule event and for a task status", () => {
    const start = loaded().scheduleStamp;
    const old = { ...SCHEDULE_EVENTS[0], id: 11 } as Event;
    const status = event(14, "task.status", { from: "running", to: "done" });
    expect(apply(loaded(), old).scheduleStamp).toBe(start);
    expect(apply(loaded(), status).scheduleStamp).toBe(start);
  });
});
