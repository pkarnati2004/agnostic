import { readFile, writeFile } from "node:fs/promises";
import type { ApiErrorBody, ConnectionResponse, ConnectionsResponse } from "@agnostic/core";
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

function remove(name: string): Promise<Response> {
  return daemon.request(`/connections/${encodeURIComponent(name)}`, { method: "DELETE" });
}

async function names(): Promise<string[]> {
  const response = (await (await daemon.request("/connections")).json()) as ConnectionsResponse;
  return response.connections.map((row) => row.name);
}

const SERVER = { url: "https://example.com/mcp", headers: { Authorization: "$TOKEN" } };

describe("/connections edges", () => {
  it("answers 404 repo-not-found for an unknown repo and leaves the file as it was", async () => {
    await add({ name: "first", ...SERVER });
    const before = await readFile(daemon.paths.mcp, "utf8");
    const response = await add({ name: "second", ...SERVER, repos: ["zzzzzzzzzz"] });
    expect(response.status).toBe(404);
    expect(((await response.json()) as ApiErrorBody).error.code).toBe("repo-not-found");
    expect(await readFile(daemon.paths.mcp, "utf8")).toBe(before);
  });

  it("refuses a repo prefix as request-invalid: the request takes whole ids", async () => {
    const repo = await daemon.addRepo();
    const response = await add({ name: "p", ...SERVER, repos: [repo.id.slice(0, 5)] });
    expect(response.status).toBe(400);
    expect(((await response.json()) as ApiErrorBody).error.code).toBe("request-invalid");
    expect(await names()).toEqual([]);
  });

  it("stores a known repo's id", async () => {
    const repo = await daemon.addRepo();
    const response = await add({ name: "p", ...SERVER, repos: [repo.id] });
    expect(((await response.json()) as ConnectionResponse).connection.repos).toEqual([repo.id]);
  });

  it("stores a repo id sent twice once", async () => {
    const repo = await daemon.addRepo();
    const response = await add({ name: "p", ...SERVER, repos: [repo.id, repo.id] });
    expect(((await response.json()) as ConnectionResponse).connection.repos).toEqual([repo.id]);
  });

  it("names the key the request sent, not the file's servers.<name> path", async () => {
    const response = await add({ name: "both", ...SERVER, command: "npx" });
    expect(response.status).toBe(400);
    const { message } = ((await response.json()) as ApiErrorBody).error;
    expect(message).not.toContain("servers.");
  });

  it("leaves a valid empty file after the last server is removed", async () => {
    await add({ name: "only", ...SERVER });
    expect((await remove("only")).status).toBe(200);
    expect(await names()).toEqual([]);
    expect(await readFile(daemon.paths.mcp, "utf8")).toContain("servers");
    expect((await add({ name: "again", ...SERVER })).status).toBe(201);
    expect(await names()).toEqual(["again"]);
  });

  it("keeps the result of an add and a remove sent at once on different names", async () => {
    await add({ name: "keep", ...SERVER });
    await add({ name: "drop", ...SERVER });
    const responses = await Promise.all([add({ name: "new", ...SERVER }), remove("drop")]);
    expect(responses.map((response) => response.status)).toEqual([201, 200]);
    expect((await names()).sort()).toEqual(["keep", "new"]);
  });

  it("answers a second remove of the same name with 404 when two arrive at once", async () => {
    await add({ name: "gone", ...SERVER });
    const responses = await Promise.all([remove("gone"), remove("gone")]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 404]);
  });

  it("answers 404 for a name the regex would never allow", async () => {
    expect((await remove("a b/c")).status).toBe(404);
  });
});

describe("a hand-edited literal credential", () => {
  const FILE = `servers:\n  hand:\n    url: https://example.com/mcp\n    headers:\n      Authorization: ${LITERAL_TOKEN}\n`;

  beforeEach(() => writeFile(daemon.paths.mcp, FILE, "utf8"));

  it("is still listed", async () => {
    expect(await names()).toEqual(["hand"]);
  });

  it("does not block POST of another server, and keeps the hand-written entry", async () => {
    expect((await add({ name: "fine", ...SERVER })).status).toBe(201);
    expect(await names()).toEqual(["hand", "fine"]);
  });

  it("still refuses a POST that carries a new literal, without repeating the value", async () => {
    const headers = { Authorization: LITERAL_TOKEN };
    const response = await add({ name: "leak", url: "https://example.com/mcp", headers });
    expect(response.status).toBe(400);
    const text = await response.text();
    expect(text).toContain("connection-literal-secret");
    expect(text).not.toContain(LITERAL_TOKEN);
    expect(await readFile(daemon.paths.mcp, "utf8")).toBe(FILE);
  });

  it("does not block DELETE of another server", async () => {
    await writeFile(
      daemon.paths.mcp,
      `${FILE}  other:\n    url: https://example.com/other\n`,
      "utf8",
    );
    expect((await remove("other")).status).toBe(200);
    expect(await names()).toEqual(["hand"]);
  });

  it("lets DELETE remove that server", async () => {
    const response = await remove("hand");
    expect(response.status).toBe(200);
    expect(await names()).toEqual([]);
    expect(await readFile(daemon.paths.mcp, "utf8")).not.toContain(LITERAL_TOKEN);
  });
});
