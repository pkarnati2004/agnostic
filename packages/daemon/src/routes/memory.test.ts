import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ApiErrorBody, MemoryInitResponse } from "@agnostic/core";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createTestDaemon, type TestDaemon } from "../test-daemon.js";

let daemon: TestDaemon;
let dir: string;

beforeEach(async () => {
  daemon = await createTestDaemon();
  dir = await mkdtemp(join(tmpdir(), "agn-memory-route-"));
});

afterEach(async () => {
  await daemon.close();
  await rm(dir, { recursive: true, force: true });
});

function init(body: string): Promise<Response> {
  return daemon.request("/memory/init", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
}

it("creates the folder, records it, and says nothing was set before", async () => {
  const root = join(dir, "memory");
  const response = await init(JSON.stringify({ path: root }));
  expect(response.status).toBe(201);
  const body = (await response.json()) as MemoryInitResponse;
  expect(body.path).toBe(root);
  expect(body.previous).toBeNull();
  expect(body.writes.map((write) => write.action)).toEqual(Array(5).fill("created"));
  expect(await readFile(daemon.paths.config, "utf8")).toContain(`path: ${root}`);
});

it("answers the path config held before on a second call", async () => {
  const root = join(dir, "memory");
  await init(JSON.stringify({ path: root }));
  const again = (await (await init(JSON.stringify({ path: root }))).json()) as MemoryInitResponse;
  expect(again.previous).toBe(root);
  expect(again.writes.map((write) => write.action)).toEqual(Array(5).fill("kept"));
});

it("uses the folder in the home when no path is given", async () => {
  const body = (await (await init("")).json()) as MemoryInitResponse;
  expect(body.path).toBe(join(daemon.home, "agnostic-memory"));
});

it("refuses a relative path", async () => {
  const response = await init('{"path":"relative/x"}');
  expect(response.status).toBe(400);
  expect(((await response.json()) as ApiErrorBody).error.code).toBe("request-invalid");
});

it("refuses a path that is a file and writes nothing, config.yaml included", async () => {
  const file = join(dir, "notes.md");
  await writeFile(file, "mine\n");
  const response = await init(JSON.stringify({ path: file }));
  expect(response.status).toBe(400);
  expect(((await response.json()) as ApiErrorBody).error.code).toBe("memory-path-not-directory");
  expect(await readdir(dir)).toEqual(["notes.md"]);
  expect(await readFile(file, "utf8")).toBe("mine\n");
  await expect(readFile(daemon.paths.config, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
});

it("keeps the other config keys and moves the path on a later call", async () => {
  await daemon.request("/config", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: '{"editor":"cursor"}',
  });
  const first = join(dir, "one");
  const second = join(dir, "two");
  await init(JSON.stringify({ path: first }));
  const moved = (await (await init(JSON.stringify({ path: second }))).json()) as MemoryInitResponse;
  expect(moved.previous).toBe(first);
  const file = await readFile(daemon.paths.config, "utf8");
  expect(file).toContain("editor: cursor");
  expect(file).toContain(`path: ${second}`);
  expect(file).not.toContain(first);
});

it("leaves the recorded path alone when a later path is refused", async () => {
  const root = join(dir, "memory");
  await init(JSON.stringify({ path: root }));
  const file = join(dir, "notes.md");
  await writeFile(file, "mine\n");
  expect((await init(JSON.stringify({ path: file }))).status).toBe(400);
  expect(await readFile(daemon.paths.config, "utf8")).toContain(`path: ${root}`);
});

it("refuses a body with a key the route does not take", async () => {
  const response = await init('{"path":"/x","force":true}');
  expect(response.status).toBe(400);
  expect(((await response.json()) as ApiErrorBody).error.code).toBe("request-invalid");
});
