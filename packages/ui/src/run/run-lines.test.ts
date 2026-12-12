import { afterAll, describe, expect, it, vi } from "vitest";
import { botRun, runRecord } from "./run-fixture";
import { missingResultLine, recordRows, runStateLine } from "./run-lines";

vi.stubEnv("TZ", "America/New_York");
afterAll(() => vi.unstubAllEnvs());

describe("runStateLine", () => {
  it("says since when a running run has run, from run.json or else from the row", () => {
    const running = botRun({ status: "running" });
    expect(runStateLine(running, runRecord({ status: "running", endedAt: null }))).toEqual({
      text: "Running unattended since 2026-12-10 03:00",
      tone: "running",
    });
    expect(runStateLine(running, null).text).toBe("Running unattended since 2026-12-10 03:00");
  });

  it("names the refused tools of a blocked run", () => {
    const record = runRecord({ status: "waiting", needed: ["Bash", "Write"], endedAt: null });
    expect(runStateLine(botRun({ status: "waiting" }), record)).toEqual({
      text: "Stopped on a refused tool: Bash, Write",
      tone: "waiting",
    });
    expect(runStateLine(botRun({ status: "waiting" }), null).text).toBe(
      "Stopped on a refused tool",
    );
  });

  it("says when a closed run ended, and the failure when there is one", () => {
    expect(runStateLine(botRun({ status: "done" }), runRecord())).toEqual({
      text: "Finished 2026-12-10 03:05",
      tone: "done",
    });
    const failed = runRecord({ status: "failed", failure: "timeout" });
    expect(runStateLine(botRun({ status: "failed" }), failed)).toEqual({
      text: "Failed: timeout at 2026-12-10 03:05",
      tone: "failed",
    });
    expect(runStateLine(botRun({ status: "failed" }), null).text).toBe(
      "Failed at 2026-12-10 03:05",
    );
    expect(runStateLine(botRun({ status: "stopped" }), runRecord({ status: "stopped" }))).toEqual({
      text: "Stopped at 2026-12-10 03:05",
      tone: "muted",
    });
  });

  it("says a queued run is starting", () => {
    expect(runStateLine(botRun({ status: "queued" }), null)).toEqual({
      text: "Starting",
      tone: "muted",
    });
  });
});

describe("missingResultLine", () => {
  it("repeats what agn result says when there is no result.md", () => {
    expect(missingResultLine(runRecord({ status: "failed", failure: "timeout" }))).toBe(
      "No result.md: the run ended failed (timeout)",
    );
    expect(missingResultLine(runRecord({ status: "done" }))).toBe(
      "No result.md: the run ended done",
    );
    expect(missingResultLine(runRecord({ status: "waiting", endedAt: null }))).toBe(
      "No result.md: the run is waiting",
    );
  });
});

describe("recordRows", () => {
  it("lists the seven fields in the file's order, with - for a null", () => {
    const record = runRecord({ status: "failed", failure: "exit", exitCode: 2, sessionId: null });
    expect(recordRows({ ...record, endedAt: null })).toEqual([
      { label: "status", value: "failed" },
      { label: "needed", value: "-" },
      { label: "failure", value: "exit" },
      { label: "exitCode", value: "2" },
      { label: "sessionId", value: "-" },
      { label: "startedAt", value: "2026-12-10 03:00" },
      { label: "endedAt", value: "-" },
    ]);
  });

  it("joins the refused tools", () => {
    const rows = recordRows(runRecord({ status: "waiting", needed: ["Bash", "Write"] }));
    expect(rows[1]).toEqual({ label: "needed", value: "Bash, Write" });
  });
});

describe("recordRows in local time", () => {
  it("formats both times in the browser's zone, across midnight, and prints - for no needed", () => {
    const rows = recordRows(
      runRecord({
        needed: [],
        startedAt: "2026-12-10T03:30:00.000Z",
        endedAt: "2026-12-10T04:10:00.000Z",
      }),
    );
    expect(rows.find((row) => row.label === "startedAt")?.value).toBe("2026-12-09 22:30");
    expect(rows.find((row) => row.label === "endedAt")?.value).toBe("2026-12-09 23:10");
    expect(rows.find((row) => row.label === "needed")?.value).toBe("-");
  });
});
