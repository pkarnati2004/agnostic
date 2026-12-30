import { chmod, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Connection, Profile } from "@agnostic/core";
import { harnessDefinition } from "@agnostic/registry";
import { renderMcpFile } from "@agnostic/sync";
import type { DaemonContext } from "./app.js";

export type McpRunConfig = {
  args: string[];
  env: Record<string, string>;
  file: string | null;
};

/**
 * Prepares per-run MCP delivery arguments for the allowed connections: a 0600 file under
 * `~/.agnostic/sessions/` for flag-based harnesses (carrying `${NAME}` references, never values),
 * or `-c` overrides for arg-based harnesses.
 */
export async function mcpRunConfig(
  ctx: DaemonContext,
  taskId: string,
  profile: Profile,
  connections: Connection[],
): Promise<McpRunConfig> {
  if (connections.length === 0) {
    return { args: [], env: {}, file: null };
  }
  const delivery = harnessDefinition(profile.harness).mcpRun;
  if (delivery === null) {
    return { args: [], env: {}, file: null };
  }
  if (delivery.kind === "config-args") {
    return { args: connections.flatMap((server) => delivery.args(server)), env: {}, file: null };
  }
  const content = renderMcpFile(delivery.syntax, connections);
  await mkdir(ctx.paths.sessions, { recursive: true });
  const file = join(ctx.paths.sessions, `agn-${taskId}.mcp.json`);
  await writeFile(file, content, { encoding: "utf8", mode: 0o600 });
  await chmod(file, 0o600);
  return { args: [delivery.flag, file], env: {}, file };
}
