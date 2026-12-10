import { writeFileSync } from "node:fs";
import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { ApiErrorBody, MemoryFilesResponse } from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveMemoryPath } from "./memory-files.js";
import { createTestDaemon, type TestDaemon } from "./test-daemon.js";

let root: string;
let outsideDir: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agn-memory-files-"));
  outsideDir = await mkdtemp(join(tmpdir(), "agn-memory-outside-"));
});

afterEach(async () => {
  await chmod(join(root, "locked"), 0o700).catch(() => undefined);
  await rm(root, { recursive: true, force: true });
  await rm(outsideDir, { recursive: true, force: true });
});

async function put(relative: string, text = "# note\n"): Promise<void> {
  const file = join(root, relative);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, text, "utf8");
}

async function code(promise: Promise<unknown>): Promise<string | undefined> {
  return promise.then(
    () => undefined,
    (cause: unknown) => (cause as { code?: string }).code,
  );
}

describe("resolveMemoryPath", () => {
  it("answers the real path of a file inside the root", async () => {
    await put("inbox/a.md");
    expect(await resolveMemoryPath(root, "inbox/a.md")).toMatch(/inbox\/a\.md$/);
  });

  it("refuses an absolute path and any .. segment, even one that stays inside", async () => {
    await put("inbox/a.md");
    for (const path of ["/etc/passwd", "../x.md", "inbox/../inbox/a.md", "inbox\\..\\x.md"]) {
      expect(await code(resolveMemoryPath(root, path)), path).toBe("memory-path-outside");
    }
  });

  it("refuses a link out of the root, and a path through one", async () => {
    await writeFile(join(outsideDir, "secret.md"), "no", "utf8");
    await mkdir(join(root, "inbox"), { recursive: true });
    await symlink(outsideDir, join(root, "inbox", "out"));
    await symlink(join(outsideDir, "secret.md"), join(root, "inbox", "secret.md"));
    for (const path of ["inbox/out", "inbox/out/secret.md", "inbox/secret.md"]) {
      expect(await code(resolveMemoryPath(root, path)), path).toBe("memory-path-outside");
    }
  });

  it("follows a link that stays inside the root", async () => {
    await put("projects/petal.md");
    await mkdir(join(root, "inbox"), { recursive: true });
    await symlink(join(root, "projects", "petal.md"), join(root, "inbox", "petal.md"));
    expect(await resolveMemoryPath(root, "inbox/petal.md")).toMatch(/projects\/petal\.md$/);
  });

  it("refuses a NUL byte as outside", async () => {
    await put("inbox/a.md");
    expect(await code(resolveMemoryPath(root, "inbox/a\0.md"))).toBe("memory-path-outside");
  });

  it("answers memory-file-not-found for a link that loops", async () => {
    await mkdir(join(root, "inbox"), { recursive: true });
    await symlink(join(root, "inbox", "loop.md"), join(root, "inbox", "loop.md"));
    expect(await code(resolveMemoryPath(root, "inbox/loop.md"))).toBe("memory-file-not-found");
  });

  it("answers memory-file-not-found for a path that is not there", async () => {
    expect(await code(resolveMemoryPath(root, "inbox/none.md"))).toBe("memory-file-not-found");
  });
});

describe("GET /memory/files", () => {
  let daemon: TestDaemon;

  afterEach(() => daemon.close());

  async function list(): Promise<MemoryFilesResponse> {
    daemon = await createTestDaemon({
      seed: (_ledger, paths) => writeFileSync(paths.config, `memory:\n  path: ${root}\n`),
    });
    const response = await daemon.request("/memory/files");
    expect(response.status).toBe(200);
    return (await response.json()) as MemoryFilesResponse;
  }

  it("lists Markdown files by group, skipping dot entries and other files", async () => {
    for (const path of [
      "README.md",
      "skills/x/SKILL.md",
      "bots/daily.md",
      "projects/petal.md",
      "inbox/sub/b.md",
      "inbox/a.md",
      ".obsidian/workspace.md",
      "inbox/.draft.md",
    ]) {
      await put(path);
    }
    await put("notes.txt", "plain");
    const body = await list();
    expect(body.root).toBe(root);
    expect(body.files.map((file) => [file.folder, file.path])).toEqual([
      ["inbox", "inbox/a.md"],
      ["inbox", "inbox/sub/b.md"],
      ["projects", "projects/petal.md"],
      ["bots", "bots/daily.md"],
      ["skills", "skills/x/SKILL.md"],
      ["root", "README.md"],
    ]);
    for (const file of body.files) {
      expect(file.size).toBe(7);
      expect(new Date(file.modifiedAt).toISOString()).toBe(file.modifiedAt);
    }
  });

  it("lists a file link that stays inside, and no folder link or link out", async () => {
    await put("inbox/a.md");
    await writeFile(join(outsideDir, "secret.md"), "no", "utf8");
    await symlink(outsideDir, join(root, "inbox", "out"));
    await symlink(join(root, "inbox", "a.md"), join(root, "inbox", "again.md"));
    await symlink(join(outsideDir, "secret.md"), join(root, "inbox", "leak.md"));
    await symlink(join(root, "inbox"), join(root, "inbox", "folder.md"));
    await symlink(join(root, "inbox", "gone.md"), join(root, "inbox", "dangling.md"));
    expect((await list()).files.map((file) => file.path)).toEqual(["inbox/a.md", "inbox/again.md"]);
  });

  it("skips an unreadable folder and node_modules instead of failing the list", async () => {
    await put("inbox/a.md");
    await put("locked/hidden.md");
    await put("projects/node_modules/pkg/README.md");
    await chmod(join(root, "locked"), 0o000);
    expect((await list()).files.map((file) => file.path)).toEqual(["inbox/a.md"]);
  });

  it("answers an empty list when the root is a file", async () => {
    await rm(root, { recursive: true, force: true });
    await writeFile(root, "not a folder", "utf8");
    expect((await list()).files).toEqual([]);
  });

  it("calls a top-level file named like a folder a root file", async () => {
    await put("inbox.md");
    expect((await list()).files).toMatchObject([{ path: "inbox.md", folder: "root" }]);
  });

  it("answers an empty list when the folder is not there", async () => {
    await rm(root, { recursive: true, force: true });
    expect((await list()).files).toEqual([]);
  });

  it("answers 409 memory-not-set with no folder set", async () => {
    daemon = await createTestDaemon();
    const response = await daemon.request("/memory/files");
    expect(response.status).toBe(409);
    expect(((await response.json()) as ApiErrorBody).error.code).toBe("memory-not-set");
  });
});
