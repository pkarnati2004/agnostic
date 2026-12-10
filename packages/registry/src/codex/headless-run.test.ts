import { describe, expect, it } from "vitest";
import { codexHeadlessRun } from "./headless-run.js";

// The JSONL `codex exec --json` prints, per its help (codex-cli 0.160.1) and the reference; not
// captured from a live run.
const EVENTS = [
  { type: "thread.started", thread_id: "0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b" },
  { type: "turn.started" },
  { type: "item.completed", item: { id: "item_0", type: "reasoning", text: "Reading notes" } },
  {
    type: "item.completed",
    item: { id: "item_1", type: "command_execution", command: "ls", status: "completed" },
  },
  { type: "item.completed", item: { id: "item_2", type: "agent_message", text: "First pass." } },
  { type: "item.completed", item: { id: "item_3", type: "agent_message", text: "Done: 2 notes." } },
  { type: "turn.completed", usage: { input_tokens: 1200, output_tokens: 80 } },
];

const jsonl = (events: unknown[]): string => events.map((e) => JSON.stringify(e)).join("\n");

describe("codexHeadlessRun", () => {
  it("runs exec with JSONL events outside a git repo, read-only by default", () => {
    expect(codexHeadlessRun.args).toEqual(["exec", "--json", "--skip-git-repo-check"]);
    expect(codexHeadlessRun.permission).toEqual({
      default: ["-s", "read-only"],
      edits: ["-s", "workspace-write"],
      full: ["--dangerously-bypass-approvals-and-sandbox"],
    });
  });

  it("takes the thread id as the session and the last agent message as the result", () => {
    expect(codexHeadlessRun.parse(`${jsonl(EVENTS)}\n`)).toEqual({
      result: "Done: 2 notes.",
      sessionId: "0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b",
      denials: [],
      failed: false,
    });
  });

  it("skips a line that is not an event", () => {
    const stdout = `warning: config\n${jsonl(EVENTS.slice(0, 1))}\n\n${jsonl(EVENTS.slice(4))}`;
    expect(codexHeadlessRun.parse(stdout).result).toBe("Done: 2 notes.");
  });

  it("skips an event of a kind it does not know and keeps the ones around it", () => {
    const unknown = { type: "turn.something_new", payload: { a: 1 } };
    const stdout = jsonl([EVENTS[0], unknown, EVENTS[4]]);
    expect(codexHeadlessRun.parse(stdout)).toMatchObject({
      result: "First pass.",
      sessionId: "0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b",
    });
  });

  it("answers an empty result when the thread started and no message came", () => {
    expect(codexHeadlessRun.parse(jsonl(EVENTS.slice(0, 2)))).toEqual({
      result: "",
      sessionId: "0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b",
      denials: [],
      failed: false,
    });
  });

  it("takes no thread id when none was printed", () => {
    expect(codexHeadlessRun.parse(jsonl(EVENTS.slice(4, 5))).sessionId).toBeNull();
  });

  it("never names a denial, so a Codex run never ends waiting", () => {
    expect(codexHeadlessRun.parse(jsonl(EVENTS)).denials).toEqual([]);
  });

  it("names no denial for a line shaped as Claude Code prints one either", () => {
    const claude = { type: "result", permission_denials: [{ tool_name: "Bash" }] };
    expect(codexHeadlessRun.parse(jsonl([claude, ...EVENTS])).denials).toEqual([]);
  });

  it("refuses output with no thread and no message with headless-output-invalid", () => {
    const cut = JSON.stringify(EVENTS[0]).slice(0, 30);
    for (const stdout of ["", "plain text", cut, jsonl([{ type: "turn.started" }])]) {
      expect(() => codexHeadlessRun.parse(stdout)).toThrowError(
        expect.objectContaining({ code: "headless-output-invalid" }),
      );
    }
  });
});
