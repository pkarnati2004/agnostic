import { readFile } from "node:fs/promises";
import type { AddClientResponse, ClientListResponse } from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isClientRoute } from "../auth.js";
import { createTestDaemon, TEST_TOKEN, type TestDaemon } from "../test-daemon.js";

type RpcFrame = {
  result?: {
    protocolVersion?: string;
    tools?: { name: string }[];
    isError?: boolean;
    content?: { text: string }[];
  };
  error?: { code: number; message: string };
};

let daemon: TestDaemon;

beforeEach(async () => {
  daemon = await createTestDaemon();
});

afterEach(() => daemon.close());

async function addClient(body: Record<string, unknown>): Promise<AddClientResponse> {
  const res = await daemon.request("/clients", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  expect(res.status).toBe(201);
  return (await res.json()) as AddClientResponse;
}

function mcpPost(token: string, body: unknown, headers: Record<string, string> = {}) {
  return daemon.app.request("/mcp", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "content-type": "application/json",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function rpc(res: Response): Promise<RpcFrame> {
  return (await res.json()) as RpcFrame;
}

describe("POST /mcp and /clients", () => {
  it("authenticates client tokens on /mcp only, rejects main token there, and never leaks the token", async () => {
    expect(isClientRoute("/mcp")).toBe(true);
    expect(isClientRoute("/tasks")).toBe(false);

    const { client, token } = await addClient({ name: "rakazo" });
    expect(token.startsWith("agnc_")).toBe(true);
    expect(client.name).toBe("rakazo");

    expect((await mcpPost(TEST_TOKEN, { jsonrpc: "2.0", id: 1, method: "ping" })).status).toBe(401);
    const onTasks = await daemon.app.request("/tasks", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(onTasks.status).toBe(401);
    const onClients = await daemon.app.request("/clients", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(onClients.status).toBe(401);

    const getMcp = await daemon.app.request("/mcp", {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(getMcp.status).toBe(405);
    expect(getMcp.headers.get("allow")).toBe("POST");

    const init = await mcpPost(token, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "x", version: "1" },
      },
    });
    expect(init.status).toBe(200);
    expect((await rpc(init)).result?.protocolVersion).toBe("2025-06-18");

    const notif = await mcpPost(token, { jsonrpc: "2.0", method: "notifications/initialized" });
    expect(notif.status).toBe(202);

    const badVer = await mcpPost(
      token,
      { jsonrpc: "2.0", id: 2, method: "ping" },
      { "MCP-Protocol-Version": "1999-01-01" },
    );
    expect(badVer.status).toBe(400);

    const badJson = await mcpPost(token, "{not json");
    expect(badJson.status).toBe(400);
    expect((await rpc(badJson)).error?.code).toBe(-32700);

    const batch = await mcpPost(token, "[]");
    expect(batch.status).toBe(400);
    expect((await rpc(batch)).error?.code).toBe(-32600);

    const revoke = await daemon.request("/clients/rakazo/revoke", { method: "POST" });
    expect(revoke.status).toBe(200);
    expect((await mcpPost(token, { jsonrpc: "2.0", id: 3, method: "ping" })).status).toBe(401);

    const list = (await (await daemon.request("/clients")).json()) as ClientListResponse;
    expect(list.clients[0]?.revokedAt).not.toBeNull();
    expect(await daemon.readLog()).not.toContain(token);
    expect((await readFile(daemon.paths.db)).toString("latin1")).not.toContain(token);
  });

  it("enforces readOnly, repos scope, allowBotRun, flags, and maxRunning limits", async () => {
    const repoA = await daemon.addRepo();
    const repoB = await daemon.addRepo();

    const ro = await addClient({ name: "reader", limits: { readOnly: true, repos: [repoA.id] } });
    const roList = await rpc(
      await mcpPost(ro.token, { jsonrpc: "2.0", id: 1, method: "tools/list" }),
    );
    const roNames = roList.result?.tools?.map((t) => t.name) ?? [];
    expect(roNames).not.toContain("agn_run");
    expect(roNames).not.toContain("agn_bot_run");

    const roRun = await rpc(
      await mcpPost(ro.token, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "agn_run", arguments: { repo: repoA.id, prompt: "hi" } },
      }),
    );
    expect(roRun.result?.isError).toBe(true);
    expect(roRun.result?.content?.[0]?.text).toContain("client-tool-denied");

    const roStatus = await rpc(
      await mcpPost(ro.token, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "agn_status", arguments: {} },
      }),
    );
    const statusBody = JSON.parse(roStatus.result?.content?.[0]?.text ?? "{}") as {
      repos: { id: string }[];
    };
    expect(statusBody.repos.map((r) => r.id)).toEqual([repoA.id]);

    const scoped = await addClient({
      name: "worker",
      limits: { repos: [repoA.id], maxRunning: 0, allowBotRun: false },
    });
    const deniedRepo = await rpc(
      await mcpPost(scoped.token, {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "agn_run", arguments: { repo: repoB.id, prompt: "hi" } },
      }),
    );
    expect(deniedRepo.result?.content?.[0]?.text).toContain("client-repo-denied");

    const deniedFlag = await rpc(
      await mcpPost(scoped.token, {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "agn_run", arguments: { repo: repoA.id, prompt: "hi", skipTests: true } },
      }),
    );
    expect(deniedFlag.result?.content?.[0]?.text).toContain("client-flag-denied");

    const deniedMax = await rpc(
      await mcpPost(scoped.token, {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: { name: "agn_run", arguments: { repo: repoA.id, prompt: "hi" } },
      }),
    );
    expect(deniedMax.result?.content?.[0]?.text).toContain("client-max-running");

    const deniedBot = await rpc(
      await mcpPost(scoped.token, {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "agn_bot_run", arguments: { bot: "daily" } },
      }),
    );
    expect(deniedBot.result?.content?.[0]?.text).toContain("client-tool-denied");
  });
});
