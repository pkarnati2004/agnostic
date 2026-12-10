import type { TaskSession } from "@agnostic/core";
import { describe, expect, it } from "vitest";
import { isUnattendedRun } from "./unattended-run";

const HANDLE: TaskSession = {
  harness: "claude-code",
  sessionId: null,
  tmuxSession: "agn-task1",
  tmuxSocket: "agn",
  launchId: "l1",
  pid: null,
  cwd: "/tmp/work",
  lastSeenAt: "2026-12-10T08:00:00.000Z",
};

describe("isUnattendedRun", () => {
  it("is a bot run with no session yet, or a session with no tmux handle", () => {
    expect(isUnattendedRun({ origin: "bot" })).toBe(true);
    expect(isUnattendedRun({ origin: "bot", session: { ...HANDLE, tmuxSession: null } })).toBe(
      true,
    );
  });

  it("is not an --attach run or a resumed one, which have a tmux handle", () => {
    expect(isUnattendedRun({ origin: "bot", session: HANDLE })).toBe(false);
  });

  it("is never a task agn started for the user", () => {
    expect(isUnattendedRun({ origin: "agn" })).toBe(false);
    expect(isUnattendedRun({ origin: "agn", session: { ...HANDLE, tmuxSession: null } })).toBe(
      false,
    );
  });
});
