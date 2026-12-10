// Flags checked against `claude --help` (2.1.337): `-p` reads the prompt from stdin when none is on
// argv, `--output-format json` prints one result object, and `--permission-mode` takes `acceptEdits`.
// The result object's keys (`result`, `session_id`, `is_error`, `permission_denials[].tool_name`)
// are unverified live: no prompt was sent to write this.
import { z } from "zod";
import { RegistryError } from "../error.js";
import type { HeadlessRun, HeadlessRunOutput } from "../harness-definition.js";

const ResultSchema = z.object({
  type: z.literal("result"),
  is_error: z.boolean().optional(),
  // An error result (a turn limit, a refused request) can come back with no final message.
  result: z.string().optional(),
  session_id: z.string().min(1).optional(),
  permission_denials: z.array(z.object({ tool_name: z.string().min(1) })).default([]),
});

export const claudeHeadlessRun: HeadlessRun = {
  args: ["-p", "--output-format", "json"],
  permission: {
    // `-p` with no mode denies every tool that would ask, and lists it in `permission_denials`.
    default: [],
    edits: ["--permission-mode", "acceptEdits"],
    full: ["--dangerously-skip-permissions"],
  },
  parse: parseClaudeResult,
};

function parseClaudeResult(stdout: string): HeadlessRunOutput {
  const parsed = ResultSchema.safeParse(jsonOrNull(stdout.trim()));
  if (!parsed.success) {
    throw new RegistryError("Claude Code did not print a result object", {
      code: "headless-output-invalid",
      hint: "Run `claude -p --output-format json` by hand to see what this version prints.",
    });
  }
  const { result, session_id, permission_denials, is_error } = parsed.data;
  return {
    result: result ?? "",
    sessionId: session_id ?? null,
    denials: [...new Set(permission_denials.map((denial) => denial.tool_name))],
    // An error result (a turn limit, a refused request) can still exit 0.
    failed: is_error === true,
  };
}

function jsonOrNull(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    // Not JSON fails the schema below, which is where the refusal is worded.
    return null;
  }
}
