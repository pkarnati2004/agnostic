import { writeFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ApiErrorBody, MemoryFileResponse } from "@agnostic/core";
import { afterEach, beforeEach, expect, it } from "vitest";
import { MEMORY_FILE_MAX_BYTES } from "../memory-files.js";
import { createTestDaemon, type TestDaemon } from "../test-daemon.js";

let daemon: TestDaemon;
let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agn-memory-file-route-"));
  await mkdir(join(root, "inbox"), { recursive: true });
  await writeFile(join(root, "inbox", "a.md"), "# A\n\nFirst note.\n", "utf8");
  daemon = await createTestDaemon({
    seed: (_ledger, paths) => writeFileSync(paths.config, `memory:\n  path: ${root}\n`),
  });
});

afterEach(async () => {
  await daemon.close();
  await rm(root, { recursive: true, force: true });
});

function read(path: string): Promise<Response> {
  return daemon.request(`/memory/file?path=${encodeURIComponent(path)}`);
}

async function refusal(response: Response): Promise<{ status: number; code: string }> {
  return { status: response.status, code: ((await response.json()) as ApiErrorBody).error.code };
}

it("answers the file's text, size and modified time", async () => {
  const response = await read("inbox/a.md");
  expect(response.status).toBe(200);
  const body = (await response.json()) as MemoryFileResponse;
  expect(Object.keys(body).sort()).toEqual(["modifiedAt", "path", "root", "size", "text"]);
  expect(body).toMatchObject({ root, path: "inbox/a.md", text: "# A\n\nFirst note.\n", size: 17 });
  expect(new Date(body.modifiedAt).toISOString()).toBe(body.modifiedAt);
});

it("refuses a path outside the root with 400 memory-path-outside", async () => {
  await symlink("/etc", join(root, "inbox", "out"));
  for (const path of ["../x.md", "/etc/passwd", "inbox/out", "inbox/out/passwd"]) {
    expect(await refusal(await read(path)), path).toEqual({
      status: 400,
      code: "memory-path-outside",
    });
  }
});

it("answers 404 for a missing path, a folder, and a file the list would not show", async () => {
  await writeFile(join(root, "notes.txt"), "plain", "utf8");
  await mkdir(join(root, ".obsidian"), { recursive: true });
  await writeFile(join(root, ".obsidian", "workspace.md"), "{}", "utf8");
  for (const path of ["inbox/none.md", "inbox", "notes.txt", ".obsidian/workspace.md"]) {
    expect(await refusal(await read(path)), path).toEqual({
      status: 404,
      code: "memory-file-not-found",
    });
  }
});

it("refuses a file over 1 MiB with 413 memory-file-too-large", async () => {
  await writeFile(join(root, "inbox", "big.md"), "x".repeat(2 * MEMORY_FILE_MAX_BYTES), "utf8");
  expect(await refusal(await read("inbox/big.md"))).toEqual({
    status: 413,
    code: "memory-file-too-large",
  });
});

it("refuses a missing, empty or extra query parameter with 400 request-invalid", async () => {
  for (const query of ["", "?path=", "?path=inbox/a.md&x=1"]) {
    const response = await daemon.request(`/memory/file${query}`);
    expect(await refusal(response), query).toEqual({ status: 400, code: "request-invalid" });
  }
});

it("answers 409 memory-not-set for both routes when no folder is set", async () => {
  await daemon.close();
  daemon = await createTestDaemon();
  for (const path of ["/memory/files", "/memory/file?path=inbox/a.md"]) {
    expect(await refusal(await daemon.request(path)), path).toEqual({
      status: 409,
      code: "memory-not-set",
    });
  }
});
