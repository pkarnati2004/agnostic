import { readFile, stat, writeFile } from "node:fs/promises";
import {
  type ApiErrorBody,
  type ConnectionResponse,
  type ConnectionsResponse,
  readConnections,
  VALUE_HINT,
} from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDaemon, type TestDaemon } from "../test-daemon.js";

let daemon: TestDaemon;

beforeEach(async () => {
  daemon = await createTestDaemon();
});

afterEach(() => daemon.close());

// Looks like a GitHub token to looksLikeSecret, and is no one's.
const LITERAL_TOKEN = "ghp_notarealtokenatall0123456789";

function add(body: unknown): Promise<Response> {
  return daemon.request("/connections", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function list(): Promise<ConnectionsResponse> {
  return (await (await daemon.request("/connections")).json()) as ConnectionsResponse;
}

async function error(response: Response): Promise<ApiErrorBody["error"]> {
  return ((await response.json()) as ApiErrorBody).error;
}

const LINEAR = {
  name: "linear",
  url: "https://mcp.linear.app/mcp",
  headers: { Authorization: "$LINEAR_API_KEY" },
};

describe("/connections", () => {
  it("answers no connections and the file's path before anything is added", async () => {
    expect(await list()).toEqual({ connections: [], file: daemon.paths.mcp });
  });

  it("adds a remote and a stdio server and lists both back with their secrets", async () => {
    const repo = await daemon.addRepo();
    const remote = await add({ ...LINEAR, repos: [repo.id] });
    expect(remote.status).toBe(201);
    expect(((await remote.json()) as ConnectionResponse).connection).toEqual({
      name: "linear",
      kind: "remote",
      url: "https://mcp.linear.app/mcp",
      headers: { Authorization: { kind: "env", name: "LINEAR_API_KEY" } },
      repos: [repo.id],
      secrets: [{ name: "LINEAR_API_KEY", set: false }],
      delivery: [],
    });
    const stdio = { name: "files", command: "npx", args: ["-y", "files"], env: { T: "$FILES_T" } };
    expect((await add({ ...stdio, repos: "all" })).status).toBe(201);
    const { connections } = await list();
    expect(connections.map((row) => [row.name, row.kind, row.repos])).toEqual([
      ["linear", "remote", [repo.id]],
      ["files", "stdio", "all"],
    ]);
    expect(connections[1]).toMatchObject({ args: ["-y", "files"], secrets: [{ name: "FILES_T" }] });
  });

  it("writes mcp.yaml owner-only, with its header line, that reads back through its own schema", async () => {
    await add(LINEAR);
    expect((await stat(daemon.paths.mcp)).mode & 0o777).toBe(0o600);
    const text = await readFile(daemon.paths.mcp, "utf8");
    expect(text.split("\n")[0]).toBe(
      "# agn connections. Values are literal or $NAME; agn secret set NAME stores the value.",
    );
    expect(text).toContain("Authorization: $LINEAR_API_KEY");
    expect(text).not.toContain("repos");
    const read = await readConnections(daemon.paths.mcp);
    expect(read.map((connection) => connection.name)).toEqual(["linear"]);
  });

  it("refuses half a variable with the hint mcp.yaml gives", async () => {
    const response = await add({ ...LINEAR, headers: { Authorization: "Bearer $TOKEN" } });
    expect(response.status).toBe(400);
    const body = await error(response);
    expect(body.code).toBe("request-invalid");
    expect(body.message).toContain(VALUE_HINT);
  });

  it("refuses a literal credential, leaves the file alone and never repeats the value", async () => {
    await add(LINEAR);
    const before = await readFile(daemon.paths.mcp, "utf8");
    const response = await add({
      name: "github",
      url: "https://example.com/mcp",
      headers: { Authorization: LITERAL_TOKEN },
    });
    expect(response.status).toBe(400);
    const text = await response.text();
    expect(text).toContain("connection-literal-secret");
    expect(text).not.toContain(LITERAL_TOKEN);
    expect(await readFile(daemon.paths.mcp, "utf8")).toBe(before);
    expect(await daemon.readLog()).not.toContain(LITERAL_TOKEN);
  });

  it("answers 409 for a name already added and 404 for a repo agn does not know", async () => {
    await add(LINEAR);
    const duplicate = await add(LINEAR);
    expect(duplicate.status).toBe(409);
    expect((await error(duplicate)).code).toBe("connection-exists");
    const unknownRepo = await add({ ...LINEAR, name: "other", repos: ["zzzzzzzzzz"] });
    expect(unknownRepo.status).toBe(404);
    expect((await error(unknownRepo)).code).toBe("repo-not-found");
  });

  it("removes a connection and answers 404 for one that is not there", async () => {
    await add(LINEAR);
    const removed = await daemon.request("/connections/linear", { method: "DELETE" });
    expect(removed.status).toBe(200);
    expect(((await removed.json()) as ConnectionResponse).connection.name).toBe("linear");
    expect((await list()).connections).toEqual([]);
    const missing = await daemon.request("/connections/linear", { method: "DELETE" });
    expect(missing.status).toBe(404);
    expect((await error(missing)).code).toBe("connection-not-found");
  });

  it("keeps both of two adds sent at once", async () => {
    const responses = await Promise.all([add(LINEAR), add({ ...LINEAR, name: "second" })]);
    expect(responses.map((response) => response.status)).toEqual([201, 201]);
    expect((await list()).connections.map((row) => row.name).sort()).toEqual(["linear", "second"]);
  });

  it("names the file when a hand edit left a key it does not know", async () => {
    await writeFile(
      daemon.paths.mcp,
      "servers:\n  a:\n    url: https://example.com\n    repoz: all\n",
    );
    const response = await daemon.request("/connections");
    expect(response.status).toBe(400);
    const body = await error(response);
    expect(body.code).toBe("ag-file-invalid");
    expect(body.message).toContain(daemon.paths.mcp);
  });
});
