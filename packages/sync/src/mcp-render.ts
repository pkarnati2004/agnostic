import type { McpServer, McpSyntax } from "@agnostic/core";
import { SyncError } from "./error.js";
import { claudeSyntax } from "./mcp-claude.js";
import { opencodeSyntax } from "./mcp-opencode.js";

/**
 * Renders a standalone per-run MCP config file with no existing file to merge into. Secret values
 * never appear in the output: `$NAME` stays in the harness's own expansion syntax (`${NAME}` or
 * `{env:NAME}`).
 */
export function renderMcpFile(syntax: McpSyntax, servers: McpServer[]): string {
  const adapter =
    syntax === "mcp-json" ? claudeSyntax : syntax === "opencode-json" ? opencodeSyntax : null;
  if (adapter === null) {
    throw new SyncError(`per-run file rendering does not support ${syntax}`, {
      code: "mcp-target-unreadable",
      hint: "Codex takes per-run servers on `-c` flags rather than a standalone file.",
    });
  }
  const planned = adapter.plan(
    { path: "run.mcp.json", file: "run.mcp.json", text: null, blocked: null },
    "run",
    servers,
  );
  return planned.text ?? "{}\n";
}
