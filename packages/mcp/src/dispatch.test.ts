import { readFile } from "node:fs/promises";
import { CoreError, type ProfilesResponse } from "@agnostic/core";
import { describe, expect, it } from "vitest";
import type { McpBackend } from "./backend.js";
import { handleRequest, type McpServer } from "./dispatch.js";
import { tools } from "./tools.js";
import { backend } from "./tools-fixture.js";

const PROFILES: ProfilesResponse = { profiles: [], detectedAt: "2026-09-11T10:00:00.000Z" };

type Frame = {
  id: string | number | null;
  result?: { content?: { text: string }[]; isError?: boolean } & Record<string, unknown>;
  error?: { code: number; message: string; data?: unknown };
};

function server(overrides: Partial<McpServer> = {}): McpServer {
  return {
    version: "1.4.0",
    tools,
    refuse: () => null,
    reportInternal: () => undefined,
    ...overrides,
  };
}

async function send(
  on: McpServer,
  method: string,
  params: Record<string, unknown> = {},
  host: McpBackend = backend({}),
): Promise<Frame> {
  return JSON.parse(await handleRequest(on, host, { id: 1, method, params })) as Frame;
}

describe("handleRequest", () => {
  it("answers initialize with the revision agn implements and the server's version", async () => {
    const frame = await send(server(), "initialize", { protocolVersion: "2099-01-01" });
    expect(frame.result).toMatchObject({
      protocolVersion: "2025-06-18",
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: "agn", version: "1.4.0" },
    });
  });

  it("lists the nine tools in the same bytes as before the package was extracted", async () => {
    const golden = await readFile(new URL("./tools-list.golden.json", import.meta.url), "utf8");
    const frame = await handleRequest(server(), backend({}), {
      id: 1,
      method: "tools/list",
      params: {},
    });
    expect(frame).toBe(JSON.stringify({ jsonrpc: "2.0", id: 1, result: JSON.parse(golden) }));
  });

  it("lists only the tools the server was given", async () => {
    const readOnly = tools.filter((tool) => tool.readOnly);
    const frame = await send(server({ tools: readOnly }), "tools/list");
    expect(frame.result?.tools).toHaveLength(6);
  });

  it("runs a tool against the backend it was handed", async () => {
    const host = backend({ profiles: () => Promise.resolve(PROFILES) });
    const frame = await send(server(), "tools/call", { name: "agn_profiles" }, host);
    expect(JSON.parse(frame.result?.content?.[0]?.text ?? "")).toEqual(PROFILES);
  });

  it("answers a tool the server refuses as an isError result with the refusal's code", async () => {
    const refusal = new CoreError("this connection is read-only", {
      code: "connection-tool-denied",
      hint: "Add the connection again without --read-only.",
    });
    const on = server({
      tools: tools.filter((tool) => tool.readOnly),
      refuse: (name) => (name === "agn_run" ? refusal : null),
    });
    const frame = await send(on, "tools/call", { name: "agn_run", arguments: { prompt: "x" } });
    expect(frame.result?.isError).toBe(true);
    expect(frame.result?.content?.[0]?.text).toBe(
      "connection-tool-denied: this connection is read-only\nhint: Add the connection again without --read-only.",
    );
  });

  it("answers a tool nobody has with -32602", async () => {
    const frame = await send(server(), "tools/call", { name: "agn_nope" });
    expect(frame.error).toMatchObject({ code: -32602, message: "unknown tool: agn_nope" });
  });

  it("answers a failure agn has no code for with -32603 and reports it to the host", async () => {
    const reported: { tool: string; cause: unknown }[] = [];
    const boom = new Error("boom");
    const on = server({ reportInternal: (tool, cause) => reported.push({ tool, cause }) });
    const host = backend({ profiles: () => Promise.reject(boom) });
    const frame = await send(on, "tools/call", { name: "agn_profiles" }, host);
    expect(frame.error).toEqual({ code: -32603, message: "internal error" });
    expect(reported).toEqual([{ tool: "agn_profiles", cause: boom }]);
  });

  it("answers an unknown method with -32601", async () => {
    expect((await send(server(), "resources/list")).error?.code).toBe(-32601);
  });
});
