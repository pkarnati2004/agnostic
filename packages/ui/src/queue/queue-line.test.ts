import type { QueueRow } from "@agnostic/core";
import { describe, expect, it } from "vitest";
import { taskRow } from "../changes/changes-fixture";
import { queueSecondLine } from "./queue-line";

const RUN = taskRow({ id: "run1", status: "done" });

describe("queueSecondLine", () => {
  it("adds nothing under a question", () => {
    expect(queueSecondLine({ kind: "question", task: { ...RUN, status: "waiting" } })).toBeNull();
  });

  it("names the refused tools in the order run.json lists them", () => {
    const row: QueueRow = {
      kind: "blocked",
      task: { ...RUN, status: "waiting" },
      needed: ["Bash", "Write"],
    };
    expect(queueSecondLine(row)).toEqual({ text: "needs Bash, Write", mono: false, tone: "muted" });
  });

  it("still says why a blocked run is listed when its run.json named no tool", () => {
    const row: QueueRow = { kind: "blocked", task: { ...RUN, status: "waiting" }, needed: [] };
    expect(queueSecondLine(row)?.text).toBe("needs a refused tool");
  });

  it("adds nothing under a run that finished with no result.md", () => {
    const row: QueueRow = { kind: "result", task: RUN, failure: null, hasResult: false };
    expect(queueSecondLine(row)).toBeNull();
  });

  it("says a finished run's result is ready, and a failed one in the failed tone", () => {
    const done: QueueRow = { kind: "result", task: RUN, failure: null, hasResult: true };
    expect(queueSecondLine(done)).toEqual({ text: "result ready", mono: false, tone: "muted" });
    const failed: QueueRow = {
      kind: "result",
      task: { ...RUN, status: "failed" },
      failure: "timeout",
      hasResult: false,
    };
    expect(queueSecondLine(failed)).toEqual({ text: "run failed", mono: false, tone: "failed" });
  });
});
