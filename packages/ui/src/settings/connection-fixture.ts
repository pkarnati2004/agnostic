import type { BotRow, ConnectionRow } from "@agnostic/core";

/** A remote that names one secret and reaches every repo. */
export const LINEAR: ConnectionRow = {
  name: "linear",
  kind: "remote",
  url: "https://mcp.linear.app/mcp",
  headers: { Authorization: { kind: "env", name: "LINEAR" } },
  repos: "all",
  secrets: [{ name: "LINEAR", set: false }],
  delivery: [],
};

/** A local server with a literal in its env, which the page must never draw. */
export const FILES: ConnectionRow = {
  name: "files",
  kind: "stdio",
  command: "npx",
  args: ["-y", "server"],
  env: { ROOT: { kind: "literal", value: "/srv/literal-root" } },
  repos: ["r1"],
  secrets: [],
  delivery: [],
};

export function bot(name: string, connections: string[]): BotRow {
  return {
    name,
    file: `/m/bots/${name}.md`,
    profile: "recommended",
    connections,
    limits: {
      repos: "all",
      maxRunning: 2,
      permissionMode: "default",
      allowIgnoreBudget: false,
      allowSkipTests: false,
      allowPush: false,
      allowPr: false,
    },
    instructions: "Do the thing.",
    problem: null,
    unknownConnections: [],
    openRuns: 0,
  };
}
