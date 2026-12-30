import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ApiErrorBody, MemoryFileResponse, MemoryFileWriteResponse } from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDaemon, type TestDaemon } from "../test-daemon.js";

let daemon: TestDaemon;
let memRoot = "";

beforeEach(async () => {
  daemon = await createTestDaemon();
  memRoot = await mkdtemp(join(tmpdir(), "agn-mem-write-"));
  const init = await daemon.request("/memory/init", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ path: memRoot }),
  });
  expect(init.status).toBe(201);
  await writeFile(join(memRoot, "inbox", "note.md"), "# Original\n", "utf8");
});

afterEach(async () => {
  await daemon.close();
  await rm(memRoot, { recursive: true, force: true });
});

async function readNote(path = "inbox/note.md"): Promise<MemoryFileResponse> {
  const res = await daemon.request(`/memory/file?path=${encodeURIComponent(path)}`);
  expect(res.status).toBe(200);
  return (await res.json()) as MemoryFileResponse;
}

describe("PUT /memory/file and POST /memory/move", () => {
  it("saves when modifiedAt matches and refuses 409 memory-file-changed when stale", async () => {
    const initial = await readNote();
    const save = await daemon.request("/memory/file", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        path: "inbox/note.md",
        text: "# Updated\n",
        modifiedAt: initial.modifiedAt,
      }),
    });
    expect(save.status).toBe(200);
    const saved = (await save.json()) as MemoryFileWriteResponse;
    expect(saved.file.path).toBe("inbox/note.md");
    expect(await readFile(join(memRoot, "inbox", "note.md"), "utf8")).toBe("# Updated\n");

    const stale = await daemon.request("/memory/file", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        path: "inbox/note.md",
        text: "# Clobber\n",
        modifiedAt: "2000-01-01T00:00:00.000Z",
      }),
    });
    expect(stale.status).toBe(409);
    expect(((await stale.json()) as ApiErrorBody).error.code).toBe("memory-file-changed");
    expect(await readFile(join(memRoot, "inbox", "note.md"), "utf8")).toBe("# Updated\n");
  });

  it("moves a file into a new folder and refuses overwrite with 409 memory-file-exists", async () => {
    const move = await daemon.request("/memory/move", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ from: "inbox/note.md", to: "projects/note.md" }),
    });
    expect(move.status).toBe(200);
    const moved = (await move.json()) as MemoryFileWriteResponse;
    expect(moved.file.path).toBe("projects/note.md");
    expect(moved.file.folder).toBe("projects");

    await writeFile(join(memRoot, "inbox", "other.md"), "other", "utf8");
    const clash = await daemon.request("/memory/move", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ from: "inbox/other.md", to: "projects/note.md" }),
    });
    expect(clash.status).toBe(409);
    expect(((await clash.json()) as ApiErrorBody).error.code).toBe("memory-file-exists");

    const outside = await daemon.request("/memory/move", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ from: "inbox/other.md", to: "../escape.md" }),
    });
    expect(outside.status).toBe(400);
    expect(((await outside.json()) as ApiErrorBody).error.code).toBe("memory-path-outside");
  });

  it("creates a new nested Markdown file when modifiedAt is null and refuses overwrite", async () => {
    const created = await daemon.request("/memory/file", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        path: "projects/petal/board.md",
        text: "## Backlog\n- [ ] Ship Liquid Glass\n",
        modifiedAt: null,
      }),
    });
    expect(created.status).toBe(200);
    const body = (await created.json()) as MemoryFileWriteResponse;
    expect(body.file.path).toBe("projects/petal/board.md");
    expect(body.file.folder).toBe("projects");
    expect(await readFile(join(memRoot, "projects", "petal", "board.md"), "utf8")).toContain(
      "Ship Liquid Glass",
    );

    const dup = await daemon.request("/memory/file", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        path: "projects/petal/board.md",
        text: "overwrite",
        modifiedAt: null,
      }),
    });
    expect(dup.status).toBe(409);
    expect(((await dup.json()) as ApiErrorBody).error.code).toBe("memory-file-exists");
  });
});
