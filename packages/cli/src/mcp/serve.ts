import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import {
  errorFrame,
  handleRequest,
  type McpBackend,
  type McpServer,
  parseIncoming,
  tools,
} from "@agnostic/mcp";
import type { CliContext } from "../context.js";
import { cliBackend } from "./backend.js";

export type McpStreams = { input: Readable; output: Writable };

/**
 * One JSON-RPC message per line in, one per line out, until `input` ends. Requests are answered as
 * they complete rather than in order, which their ids make legal, so a slow `agn_run` does not hold
 * a `ping` behind it. Nothing but protocol lines is ever written to `output`.
 */
export async function serveMcp(
  ctx: CliContext,
  version: string,
  streams: McpStreams,
): Promise<void> {
  const server = stdioServer(ctx, version);
  const backend = cliBackend(ctx);
  const lines = createInterface({ input: streams.input, crlfDelay: Number.POSITIVE_INFINITY });
  const pending = new Set<Promise<void>>();
  for await (const line of lines) {
    if (line.trim() === "") {
      continue;
    }
    const answered = answer(server, backend, line, streams.output);
    pending.add(answered);
    void answered.finally(() => pending.delete(answered));
  }
  // The client closed its end; a call still in flight has an answer coming, and it gets to send it.
  await Promise.all(pending);
}

/** The user who started `agn mcp` may use every tool agn has. */
function stdioServer(ctx: CliContext, version: string): McpServer {
  return {
    version,
    tools,
    refuse: () => null,
    reportInternal(tool, cause) {
      // Said on stderr because stdout is the protocol.
      ctx.io.err(`agn mcp: ${tool} failed: ${cause instanceof Error ? cause.message : cause}`);
    },
  };
}

async function answer(
  server: McpServer,
  backend: McpBackend,
  line: string,
  output: Writable,
): Promise<void> {
  const incoming = parseIncoming(line);
  if (incoming.kind === "invalid") {
    write(output, errorFrame(incoming.id, incoming.code, incoming.message));
    return;
  }
  // A notification is never answered, and neither is a response to a request agn never sent.
  if (incoming.kind !== "request") {
    return;
  }
  write(output, await handleRequest(server, backend, incoming.request));
}

function write(output: Writable, message: string): void {
  output.write(`${message}\n`);
}
