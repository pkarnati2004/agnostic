import { type CoreError, describeIssues } from "@agnostic/core";
import { z } from "zod";
import type { McpBackend } from "./backend.js";
import {
  errorFrame,
  INTERNAL_ERROR,
  INVALID_PARAMS,
  type JsonRpcId,
  type JsonRpcRequest,
  METHOD_NOT_FOUND,
  resultMessage,
} from "./json-rpc.js";
import { type McpTool, type ToolResult, toolDefinition, toolError, toolResult } from "./tool.js";
import { findTool } from "./tools.js";

/** The revision agn implements. The server answers with it whatever the client asked for. */
export const PROTOCOL_VERSION = "2025-06-18";

const INSTRUCTIONS =
  "agn runs coding agents on tasks. Each task gets a git worktree and a branch of its own, its own agent session, and a record of what it changed and what it cost. agn_status and agn_task read that state, agn_recommend says which agent suits a prompt, and agn_run starts an agent on a task in its own worktree and answers at once - the agent goes on working after the call has returned. agn_stop ends a session, agn_resume brings one back, and agn_handoff passes a task's work to another agent with a note.";

const CallParamsSchema = z.object({
  name: z.string().min(1),
  arguments: z.record(z.string(), z.unknown()).optional(),
});

/** What differs between the hosts of one MCP server: its version, its tools, where internal errors are reported. */
export type McpServer = {
  version: string;
  tools: McpTool<unknown>[];
  /** A tool agn has that this caller may not use: answered as an isError result; null means unknown tool (-32602). */
  refuse(name: string): CoreError | null;
  /** For a failure agn has no code for; the CLI writes stderr, the daemon its log. */
  reportInternal(tool: string, cause: unknown): void;
  /** Optional poll interval for `agn_wait` in ms (overrides backend default in tests). */
  pollMs?: number;
};

/** One request in, its one response frame out; reading and writing the frames is the host's job. */
export async function handleRequest(
  server: McpServer,
  backend: McpBackend,
  request: JsonRpcRequest,
): Promise<string> {
  const { id, method, params } = request;
  switch (method) {
    case "initialize":
      return resultMessage(id, initializeResult(server.version));
    case "ping":
      return resultMessage(id, {});
    case "tools/list":
      return resultMessage(id, { tools: server.tools.map(toolDefinition) });
    case "tools/call":
      return await call(server, backend, id, params);
    default:
      return errorFrame(id, METHOD_NOT_FOUND, `method not found: ${method}`);
  }
}

function initializeResult(version: string): Record<string, unknown> {
  return {
    protocolVersion: PROTOCOL_VERSION,
    capabilities: { tools: { listChanged: false } },
    serverInfo: { name: "agn", version },
    instructions: INSTRUCTIONS,
  };
}

async function call(
  server: McpServer,
  backend: McpBackend,
  id: JsonRpcId,
  params: Record<string, unknown>,
): Promise<string> {
  const parsed = CallParamsSchema.safeParse(params);
  if (!parsed.success) {
    return errorFrame(id, INVALID_PARAMS, "invalid params", describeIssues(parsed.error));
  }
  const { name } = parsed.data;
  const tool = findTool(name, server.tools);
  if (tool === null) {
    const refusal = server.refuse(name);
    return refusal === null
      ? errorFrame(id, INVALID_PARAMS, `unknown tool: ${name}`)
      : resultMessage(id, toolError(refusal));
  }
  const args = tool.schema.safeParse(parsed.data.arguments ?? {});
  if (!args.success) {
    const message = `invalid arguments for ${tool.name}`;
    return errorFrame(id, INVALID_PARAMS, message, describeIssues(args.error));
  }
  const bound = server.pollMs === undefined ? backend : { ...backend, pollMs: server.pollMs };
  return await invoke(server, bound, id, tool, args.data);
}

async function invoke(
  server: McpServer,
  backend: McpBackend,
  id: JsonRpcId,
  tool: McpTool<unknown>,
  args: unknown,
): Promise<string> {
  try {
    return resultMessage(id, await callResult(backend, tool, args));
  } catch (cause) {
    // Nothing agn has a code for: a bug here, which the host reports where the caller cannot see it.
    server.reportInternal(tool.name, cause);
    return errorFrame(id, INTERNAL_ERROR, "internal error");
  }
}

/** A CoreError is an answer the agent can read; anything else travels on to become -32603. */
async function callResult(
  backend: McpBackend,
  tool: McpTool<unknown>,
  args: unknown,
): Promise<ToolResult> {
  try {
    return toolResult(await tool.run(backend, args));
  } catch (cause) {
    return toolError(cause);
  }
}
