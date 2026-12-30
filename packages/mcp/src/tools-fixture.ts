// The rows, the backend and the call helper the tool test files share.
import type { RepoListRow, Task, UsageSum } from "@agnostic/core";
import type { McpBackend, McpClient } from "./backend.js";
import { findTool } from "./tools.js";

export const REPO: RepoListRow = {
  id: "r7k2m4pqrs",
  path: "/work/api",
  kind: "git",
  name: "api",
  addedAt: "2026-09-11T10:00:00.000Z",
  status: "active",
  testCommand: null,
  pathPresent: true,
};

export const OTHER_REPO: RepoListRow = {
  ...REPO,
  id: "z9q8w7e6r5",
  path: "/work/web",
  name: "web",
};

export const TASK: Task = {
  id: "t3n9v2wxyz",
  repoId: REPO.id,
  title: "add a --verbose flag",
  prompt: "add a --verbose flag",
  profileId: "claude-code:default:native",
  worktreePath: "/w/one",
  branch: "agn/flag",
  status: "running",
  origin: "agn",
  baseCommit: null,
  compareId: null,
  bot: null,
  startedBy: null,
  createdAt: "2026-09-11T10:00:00.000Z",
  updatedAt: "2026-09-11T10:00:00.000Z",
};

export const USAGE: UsageSum = {
  tokens: 12,
  tokensInput: 8,
  tokensOutput: 4,
  tokensCacheRead: 0,
  tokensCacheWrite: 0,
  costUsd: null,
};

/** The host's two defaults: the repo a tool gets when it names none, and the task likewise. */
export type Defaults = { repoId?: string; taskId?: string | null };

/**
 * A backend over a stub client. A named repo passes through as given, the way an id or prefix
 * does in every host; resolving paths is the host's own concern and is tested there.
 */
export function backend(client: Partial<McpClient>, defaults: Defaults = {}): McpBackend {
  const { repoId = REPO.id, taskId = null } = defaults;
  return {
    client: client as McpClient,
    resolveRepo: (flag) => Promise.resolve(flag ?? repoId),
    defaultTaskId: () => Promise.resolve(taskId),
  };
}

/** What the server does with a `tools/call`: parse the arguments, then run the tool. */
export async function call(on: McpBackend, name: string, args: unknown = {}): Promise<unknown> {
  const tool = findTool(name);
  if (tool === null) {
    throw new Error(`${name} is not a tool`);
  }
  return await tool.run(on, tool.schema.parse(args));
}
