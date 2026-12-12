import { writeFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ApiErrorBody, MemoryFileResponse, MemoryFilesResponse } from "@agnostic/core";
import { afterEach, beforeEach, expect, it } from "vitest";
import { MEMORY_FILE_MAX_BYTES } from "../memory-files.js";
import { createTestDaemon, type TestDaemon } from "../test-daemon.js";

let daemon: TestDaemon;
let root: string;
let elsewhere: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agn-memory-edge-"));
  elsewhere = await mkdtemp(join(tmpdir(), "agn-memory-edge-out-"));
  await mkdir(join(root, "inbox"), { recursive: true });
  await writeFile(join(root, "inbox", "a.md"), "# A\n", "utf8");
  daemon = await createTestDaemon({
    seed: (_ledger, paths) => writeFileSync(paths.config, `memory:\n  path: ${root}\n`),
  });
});

afterEach(async () => {
  await daemon.close();
  await rm(root, { recursive: true, force: true });
  await rm(elsewhere, { recursive: true, force: true });
});

function raw(query: string): Promise<Response> {
  return daemon.request(`/memory/file?${query}`);
}

function read(path: string): Promise<Response> {
  return raw(`path=${encodeURIComponent(path)}`);
}

async function outcome(response: Response): Promise<[number, string | undefined]> {
  const body = (await response.json()) as Partial<ApiErrorBody>;
  return [response.status, body.error?.code];
}

it("refuses encoded dot segments and encoded separators that climb out", async () => {
  for (const query of [
    "path=%2e%2e%2fx.md",
    "path=inbox%2F..%2F..%2Fx.md",
    "path=%2Fetc%2Fhosts",
    "path=a%00b",
    "path=inbox%2Fa.md%00.txt",
  ]) {
    expect(await outcome(await raw(query)), query).toEqual([400, "memory-path-outside"]);
  }
});

it("reads a file named by an encoded slash, and a nested one", async () => {
  await mkdir(join(root, "projects", "deep", "er"), { recursive: true });
  await writeFile(join(root, "projects", "deep", "er", "n.md"), "nested", "utf8");
  const encoded = (await (await raw("path=inbox%2Fa.md")).json()) as MemoryFileResponse;
  expect(encoded.path).toBe("inbox/a.md");
  const nested = (await (await read("projects/deep/er/n.md")).json()) as MemoryFileResponse;
  expect(nested).toMatchObject({ path: "projects/deep/er/n.md", text: "nested", size: 6 });
});

it("refuses a file link that points outside, and reads a link that stays inside", async () => {
  await writeFile(join(elsewhere, "secret.md"), "no", "utf8");
  await symlink(join(elsewhere, "secret.md"), join(root, "inbox", "leak.md"));
  await symlink(join(root, "inbox", "a.md"), join(root, "inbox", "alias.md"));
  expect(await outcome(await read("inbox/leak.md"))).toEqual([400, "memory-path-outside"]);
  const alias = await read("inbox/alias.md");
  expect(alias.status).toBe(200);
  expect(((await alias.json()) as MemoryFileResponse).text).toBe("# A\n");
});

it("accepts a file of exactly 1 MiB and refuses one byte more", async () => {
  await writeFile(join(root, "inbox", "edge.md"), "x".repeat(MEMORY_FILE_MAX_BYTES), "utf8");
  await writeFile(join(root, "inbox", "over.md"), "x".repeat(MEMORY_FILE_MAX_BYTES + 1), "utf8");
  const edge = await read("inbox/edge.md");
  expect(edge.status).toBe(200);
  expect(((await edge.json()) as MemoryFileResponse).size).toBe(MEMORY_FILE_MAX_BYTES);
  expect(await outcome(await read("inbox/over.md"))).toEqual([413, "memory-file-too-large"]);
});

it("refuses a non-Markdown name, a folder and a trailing-slash path", async () => {
  await writeFile(join(root, "inbox", "a.md.bak"), "x", "utf8");
  for (const path of ["inbox/a.md.bak", "inbox", "inbox/", "inbox/a.md/"]) {
    const [status] = await outcome(await read(path));
    expect([404, 400], path).toContain(status);
  }
});

it("lists nested folders in group order and skips a dot folder and a directory link", async () => {
  await mkdir(join(root, "skills", "x"), { recursive: true });
  await mkdir(join(root, ".git"), { recursive: true });
  await writeFile(join(root, "skills", "x", "SKILL.md"), "s", "utf8");
  await writeFile(join(root, ".git", "n.md"), "g", "utf8");
  await writeFile(join(root, "inbox", "b.md"), "b", "utf8");
  await writeFile(join(root, "z.md"), "z", "utf8");
  await symlink(elsewhere, join(root, "linked"));
  const body = (await (await daemon.request("/memory/files")).json()) as MemoryFilesResponse;
  expect(body.files.map((file) => file.path)).toEqual([
    "inbox/a.md",
    "inbox/b.md",
    "skills/x/SKILL.md",
    "z.md",
  ]);
});

it("lists nothing for an empty folder", async () => {
  await rm(join(root, "inbox"), { recursive: true });
  const body = (await (await daemon.request("/memory/files")).json()) as MemoryFilesResponse;
  expect(body).toEqual({ root, files: [] });
});
