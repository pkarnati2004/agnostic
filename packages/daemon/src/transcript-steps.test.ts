import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseLiveActivity, parsePendingPrompt } from "./task-steps.js";
import { findTranscriptFile, parseTranscriptSteps } from "./transcript-steps.js";

const dirs: string[] = [];

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("transcript-steps", () => {
  it("parses message blocks and tool calls from JSONL transcripts", async () => {
    const dir = await mkdtemp(join(tmpdir(), "agn-steps-"));
    dirs.push(dir);
    const file = join(dir, "sess-1234.jsonl");
    await writeFile(
      file,
      [
        JSON.stringify({
          type: "user",
          timestamp: "2026-12-30T10:00:00.000Z",
          message: { content: "Add CSV export" },
        }),
        JSON.stringify({
          type: "assistant",
          timestamp: "2026-12-30T10:00:05.000Z",
          message: {
            content: [
              { type: "thinking", thinking: "Check existing list serializer first." },
              { type: "tool_use", name: "Read", input: { file_path: "src/rsvp/list.ts" } },
              { type: "tool_use", name: "Edit", input: { file_path: "src/rsvp/export.ts" } },
              { type: "tool_use", name: "Bash", input: { command: "pnpm test" } },
              { type: "text", text: "Done and tests pass." },
            ],
          },
        }),
      ].join("\n"),
    );

    expect(await findTranscriptFile(dir, "sess-1234")).toBe(file);
    const steps = await parseTranscriptSteps(file);
    expect(steps.map((s) => s.kind)).toEqual([
      "user",
      "thought",
      "read",
      "edited",
      "ran",
      "assistant",
    ]);
    expect(steps[2]?.detail).toBe("src/rsvp/list.ts");
    expect(steps[4]?.detail).toBe("pnpm test");
    expect(steps[5]?.title).toBe("Done and tests pass.");
  });

  it("parses payload-shaped rollout lines", async () => {
    const dir = await mkdtemp(join(tmpdir(), "agn-steps-"));
    dirs.push(dir);
    const file = join(dir, "rollout-abcd.jsonl");
    await writeFile(
      file,
      [
        JSON.stringify({
          timestamp: "2026-12-30T11:00:00.000Z",
          type: "event_msg",
          payload: { type: "user_message", message: "Fix parser" },
        }),
        JSON.stringify({
          timestamp: "2026-12-30T11:00:02.000Z",
          type: "response_item",
          payload: {
            type: "function_call",
            name: "exec_command",
            arguments: JSON.stringify({ cmd: "pnpm vitest" }),
          },
        }),
        JSON.stringify({
          timestamp: "2026-12-30T11:00:04.000Z",
          type: "event_msg",
          payload: { type: "agent_message", message: "Fixed and green." },
        }),
      ].join("\n"),
    );

    const steps = await parseTranscriptSteps(file);
    expect(steps.map((s) => [s.kind, s.detail])).toEqual([
      ["user", "Fix parser"],
      ["ran", "pnpm vitest"],
      ["assistant", "Fixed and green."],
    ]);
  });

  it("skips wrapped task prompt boilerplate and parses interactive tmux menus", async () => {
    const dir = await mkdtemp(join(tmpdir(), "agn-steps-"));
    dirs.push(dir);
    const file = join(dir, "rollout-wrap.jsonl");
    await writeFile(
      file,
      [
        JSON.stringify({
          timestamp: "2026-12-30T11:00:00.000Z",
          type: "response_item",
          payload: {
            type: "message",
            role: "user",
            content: [
              { type: "input_text", text: "# Task ab12: look around\n\n## Spec\nlook around" },
            ],
          },
        }),
        JSON.stringify({
          timestamp: "2026-12-30T11:00:01.000Z",
          type: "response_item",
          payload: {
            type: "message",
            role: "assistant",
            content: [{ type: "output_text", text: "Here is what I found in the repo." }],
          },
        }),
      ].join("\n"),
    );

    const steps = await parseTranscriptSteps(file);
    expect(steps.map((s) => [s.kind, s.detail])).toEqual([
      ["assistant", "Here is what I found in the repo."],
    ]);

    const screen = [
      "Hooks need review",
      "5 hooks are new or changed.",
      "Hooks can run outside the sandbox after you trust them.",
      "> 1. Review hooks",
      "  2. Trust all and continue",
      "  3. Continue without trusting (hooks won't run)",
      "enter confirm · esc skip",
    ].join("\n");
    expect(parsePendingPrompt(screen)).toEqual({
      title: "Hooks need review",
      body: "5 hooks are new or changed. Hooks can run outside the sandbox after you trust them.",
      choices: [
        { key: "1", label: "1. Review hooks" },
        { key: "2", label: "2. Trust all and continue" },
        { key: "3", label: "3. Continue without trusting (hooks won't run)" },
      ],
    });

    expect(parseLiveActivity("• Working (37s · esc to interrupt)\n> Ask Codex")).toBe(
      "Working (37s)",
    );
  });
});
