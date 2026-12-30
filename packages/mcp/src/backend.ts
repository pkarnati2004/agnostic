import type { DaemonClient } from "@agnostic/core";

/** The daemon operations the MCP tools call, and nothing a tool has no use for. */
export type McpClient = Pick<
  DaemonClient,
  | "listRepos"
  | "listTasks"
  | "listAllTasks"
  | "getTask"
  | "taskOutcome"
  | "taskUsage"
  | "recommend"
  | "usage"
  | "profiles"
  | "queue"
  | "runTask"
  | "runBot"
  | "handoffTask"
  | "stopTask"
  | "resumeTask"
>;

/** What a tool needs from whoever hosts it: the daemon's operations and the two defaults the CLI reads from its cwd. */
export type McpBackend = {
  client: McpClient;
  /** A repo id, prefix or path, or the host's default repo when `flag` is undefined; answers an id. */
  resolveRepo(flag: string | undefined): Promise<string>;
  /** The task a tool works on when it is given none; null when the host has no such default. */
  defaultTaskId(): Promise<string | null>;
  /** Poll interval for `agn_wait` in ms; defaults to 2000ms. */
  pollMs?: number;
};
