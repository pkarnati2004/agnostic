import type { McpServer, McpValue } from "@agnostic/core";

/**
 * Per-run `-c` overrides for Codex: adds the allowed connections for this launch only, without
 * editing `~/.codex/config.toml`. Secret values never appear here; only `$NAME` variable names do.
 */
export function codexMcpServerArgs(server: McpServer): string[] {
  const prefix = `mcp_servers.${tomlKey(server.name)}`;
  if (server.kind === "stdio") {
    return stdioArgs(prefix, server);
  }
  return remoteArgs(prefix, server);
}

function stdioArgs(prefix: string, server: Extract<McpServer, { kind: "stdio" }>): string[] {
  const args = ["-c", `${prefix}.command=${tomlString(server.command)}`];
  if (server.args.length > 0) {
    args.push("-c", `${prefix}.args=[${server.args.map(tomlString).join(", ")}]`);
  }
  const literals = literalEntries(server.env);
  if (literals.length > 0) {
    args.push("-c", `${prefix}.env=${tomlInlineTable(literals)}`);
  }
  // Codex forwards env vars only under their own name (`env_vars = ["NAME"]`).
  const envVars = Object.entries(server.env)
    .filter(([key, value]) => value.kind === "env" && value.name === key)
    .map(([key]) => key);
  if (envVars.length > 0) {
    args.push("-c", `${prefix}.env_vars=[${envVars.map(tomlString).join(", ")}]`);
  }
  return args;
}

function remoteArgs(prefix: string, server: Extract<McpServer, { kind: "remote" }>): string[] {
  const args = ["-c", `${prefix}.url=${tomlString(server.url)}`];
  const literals = literalEntries(server.headers);
  if (literals.length > 0) {
    args.push("-c", `${prefix}.http_headers=${tomlInlineTable(literals)}`);
  }
  const envHeaders = Object.entries(server.headers)
    .filter((entry): entry is [string, { kind: "env"; name: string }] => entry[1].kind === "env")
    .map(([key, value]): [string, string] => [key, value.name]);
  if (envHeaders.length > 0) {
    args.push("-c", `${prefix}.env_http_headers=${tomlInlineTable(envHeaders)}`);
  }
  return args;
}

function literalEntries(values: Record<string, McpValue>): [string, string][] {
  return Object.entries(values)
    .filter(
      (entry): entry is [string, { kind: "literal"; value: string }] => entry[1].kind === "literal",
    )
    .map(([key, value]) => [key, value.value]);
}

function tomlInlineTable(entries: [string, string][]): string {
  const body = entries.map(([key, value]) => `${tomlKey(key)} = ${tomlString(value)}`).join(", ");
  return `{ ${body} }`;
}

function tomlKey(key: string): string {
  return /^[A-Za-z0-9_-]+$/.test(key) ? key : tomlString(key);
}

function tomlString(value: string): string {
  return JSON.stringify(value);
}
