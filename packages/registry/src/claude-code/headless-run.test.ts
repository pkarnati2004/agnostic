import { describe, expect, it } from "vitest";
import { claudeHeadlessRun } from "./headless-run.js";

// The shape `claude -p --output-format json` prints, per its own help (2.1.337) and the reference;
// not captured from a live run.
const RESULT = {
  type: "result",
  subtype: "success",
  is_error: false,
  duration_ms: 4120,
  num_turns: 3,
  result: "Summarised two notes into inbox/2026-12-10.md.",
  session_id: "4f1c2a9e-1111-4c2b-9d3e-0a1b2c3d4e5f",
  total_cost_usd: 0.0123,
  permission_denials: [],
};

const BLOCKED = {
  ...RESULT,
  result: "I need to run a shell command to finish.",
  permission_denials: [
    { tool_name: "Bash", tool_use_id: "toolu_01", tool_input: { command: "ls" } },
    { tool_name: "Bash", tool_use_id: "toolu_02", tool_input: { command: "pwd" } },
    { tool_name: "Write", tool_use_id: "toolu_03", tool_input: { file_path: "a.md" } },
  ],
};

describe("claudeHeadlessRun", () => {
  it("runs -p with one JSON result, and relaxes nothing in default mode", () => {
    expect(claudeHeadlessRun.args).toEqual(["-p", "--output-format", "json"]);
    expect(claudeHeadlessRun.permission).toEqual({
      default: [],
      edits: ["--permission-mode", "acceptEdits"],
      full: ["--dangerously-skip-permissions"],
    });
  });

  it("reads the final message and the session id", () => {
    expect(claudeHeadlessRun.parse(JSON.stringify(RESULT))).toEqual({
      result: "Summarised two notes into inbox/2026-12-10.md.",
      sessionId: "4f1c2a9e-1111-4c2b-9d3e-0a1b2c3d4e5f",
      denials: [],
      failed: false,
    });
  });

  it("names each refused tool once, in the order it was refused", () => {
    expect(claudeHeadlessRun.parse(`${JSON.stringify(BLOCKED)}\n`).denials).toEqual([
      "Bash",
      "Write",
    ]);
  });

  it("reads an error result as failed, keeping its message and session", () => {
    const parsed = claudeHeadlessRun.parse(
      JSON.stringify({ ...RESULT, is_error: true, result: "Reached the turn limit." }),
    );
    expect(parsed).toEqual({
      result: "Reached the turn limit.",
      sessionId: RESULT.session_id,
      denials: [],
      failed: true,
    });
  });

  it("names two different refused tools in the order they came", () => {
    const two = {
      ...RESULT,
      permission_denials: [{ tool_name: "Write" }, { tool_name: "Bash" }],
    };
    expect(claudeHeadlessRun.parse(JSON.stringify(two)).denials).toEqual(["Write", "Bash"]);
  });

  it("answers a null session id when the result carries none", () => {
    const { session_id: _dropped, ...rest } = RESULT;
    expect(claudeHeadlessRun.parse(JSON.stringify(rest)).sessionId).toBeNull();
  });

  it("answers an empty result for an error result with no message", () => {
    const { result: _dropped, ...rest } = RESULT;
    const parsed = claudeHeadlessRun.parse(JSON.stringify({ ...rest, is_error: true }));
    expect(parsed).toMatchObject({ result: "", sessionId: RESULT.session_id, failed: true });
  });

  it("refuses output that is not a result object with headless-output-invalid", () => {
    const truncated = JSON.stringify(RESULT).slice(0, 40);
    for (const stdout of [
      "",
      "  \n",
      "plain text",
      truncated,
      "[]",
      JSON.stringify({ type: "assistant" }),
    ]) {
      expect(() => claudeHeadlessRun.parse(stdout)).toThrowError(
        expect.objectContaining({ code: "headless-output-invalid" }),
      );
    }
  });
});
