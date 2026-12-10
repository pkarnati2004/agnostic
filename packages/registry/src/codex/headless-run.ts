// Flags for codex-cli 0.160.1, the version installed on the build machine: `exec` reads the prompt
// from stdin when none is on argv, `--json` prints events as JSONL, `-s` takes `read-only` and
// `workspace-write`. Each flag name is in that binary; `codex exec --help` was not run, so drop a
// flag a build rejects. The event shapes (`thread.started` with `thread_id`, `item.completed` with
// an `agent_message` item and its `text`) are unverified live: no prompt was sent to write this. No
// event that marks a failed run is confirmed, so `failed` is always false and the exit code decides.
import { z } from "zod";
import { RegistryError } from "../error.js";
import type { HeadlessRun, HeadlessRunOutput } from "../harness-definition.js";

const EventSchema = z.union([
  z.object({ type: z.literal("thread.started"), thread_id: z.string().min(1) }),
  z.object({
    type: z.literal("item.completed"),
    item: z.object({ type: z.literal("agent_message"), text: z.string() }),
  }),
]);

export const codexHeadlessRun: HeadlessRun = {
  // Outside a git repo `exec` refuses to start, and a home run's directory is not one.
  args: ["exec", "--json", "--skip-git-repo-check"],
  permission: {
    default: ["-s", "read-only"],
    edits: ["-s", "workspace-write"],
    full: ["--dangerously-bypass-approvals-and-sandbox"],
  },
  parse: parseCodexEvents,
};

/**
 * The last agent message is the result. `exec` reports no refused tools on stdout, so a Codex run
 * never names a denial: its sandbox refuses the command and the agent carries on.
 */
function parseCodexEvents(stdout: string): HeadlessRunOutput {
  let sessionId: string | null = null;
  let result: string | null = null;
  let events = 0;
  for (const line of stdout.split("\n")) {
    const event = EventSchema.safeParse(jsonOrNull(line.trim()));
    if (!event.success) {
      continue;
    }
    events += 1;
    if (event.data.type === "thread.started") {
      sessionId = event.data.thread_id;
    } else {
      result = event.data.item.text;
    }
  }
  if (events === 0) {
    throw new RegistryError("Codex did not print a thread or a message", {
      code: "headless-output-invalid",
      hint: "Run `codex exec --json` by hand to see what this version prints.",
    });
  }
  return { result: result ?? "", sessionId, denials: [], failed: false };
}

function jsonOrNull(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    // A line that is not an event fails the schema and is skipped, as a blank one is.
    return null;
  }
}
