import { describe, expect, it } from "vitest";
import { type ScheduleTableRow, toSchedule } from "./schedule-row.js";

const row: ScheduleTableRow = {
  id: "s4c8h2wxyz",
  bot: "daily",
  trigger_json: JSON.stringify({ kind: "every", everyMs: 60_000 }),
  enabled: 1,
  catch_up: 0,
  repo_id: null,
  prompt: null,
  last_run_at: null,
  last_task_id: null,
  next_run_at: null,
  created_at: "2026-12-10T12:00:00.000Z",
  updated_at: "2026-12-10T12:00:00.000Z",
};

describe("toSchedule", () => {
  it("maps 0 and 1 to booleans and parses the trigger", () => {
    expect(toSchedule(row)).toMatchObject({
      enabled: true,
      catchUp: false,
      trigger: { kind: "every", everyMs: 60_000 },
    });
  });

  it("answers ledger-row-invalid for a trigger that fails the schema", () => {
    const bad = { ...row, trigger_json: JSON.stringify({ kind: "every", everyMs: 5 }) };
    expect(() => toSchedule(bad)).toThrowError(
      expect.objectContaining({ code: "ledger-row-invalid" }),
    );
  });

  it("answers ledger-row-invalid for a row with a bad column", () => {
    expect(() => toSchedule({ ...row, id: "nope" })).toThrowError(
      expect.objectContaining({ code: "ledger-row-invalid" }),
    );
  });

  it("answers ledger-row-invalid for trigger_json that is not JSON, not a raw SyntaxError", () => {
    expect(() => toSchedule({ ...row, trigger_json: "{not json" })).toThrowError(
      expect.objectContaining({ code: "ledger-row-invalid" }),
    );
  });
});
