import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ConfigError } from "./error.js";
import { initMemoryFolder, MEMORY_README } from "./memory-folder.js";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "agn-memory-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const ENTRIES = ["", "inbox", "bots", "skills", "README.md"];

async function mtimes(root: string): Promise<number[]> {
  return Promise.all(ENTRIES.map(async (name) => (await stat(join(root, name))).mtimeMs));
}

describe("initMemoryFolder", () => {
  it("creates the root, the three subfolders and the README on a fresh path", async () => {
    const root = join(dir, "deep", "memory");
    const result = await initMemoryFolder(root);
    expect(result).toEqual({
      path: root,
      writes: ENTRIES.map((name) => ({ file: join(root, name), action: "created" })),
    });
    expect(await readFile(join(root, "README.md"), "utf8")).toBe(MEMORY_README);
  });

  it("keeps every entry on a second run and changes no mtime", async () => {
    const root = join(dir, "memory");
    await initMemoryFolder(root);
    const before = await mtimes(root);
    const again = await initMemoryFolder(root);
    expect(again.writes.map((write) => write.action)).toEqual(ENTRIES.map(() => "kept"));
    expect(await mtimes(root)).toEqual(before);
  });

  it("adopts an existing folder by adding only what is missing", async () => {
    const root = join(dir, "vault");
    await mkdir(join(root, "inbox"), { recursive: true });
    await writeFile(join(root, "README.md"), "mine\n");
    await writeFile(join(root, "notes.md"), "notes\n");
    const result = await initMemoryFolder(root);
    expect(result.writes.filter((write) => write.action === "created")).toEqual([
      { file: join(root, "bots"), action: "created" },
      { file: join(root, "skills"), action: "created" },
    ]);
    expect(await readFile(join(root, "README.md"), "utf8")).toBe("mine\n");
    expect(await readFile(join(root, "notes.md"), "utf8")).toBe("notes\n");
    expect((await readdir(root)).sort()).toEqual([
      "README.md",
      "bots",
      "inbox",
      "notes.md",
      "skills",
    ]);
  });

  it("refuses a root that is a file and writes nothing", async () => {
    const root = join(dir, "file.md");
    await writeFile(root, "x");
    await expect(initMemoryFolder(root)).rejects.toMatchObject({
      code: "memory-path-not-directory",
      file: root,
    });
    await expect(initMemoryFolder(join(root, "below"))).rejects.toBeInstanceOf(ConfigError);
    expect(await readdir(dir)).toEqual(["file.md"]);
  });

  it("refuses a subfolder name taken by a file before creating anything", async () => {
    const root = join(dir, "memory");
    await mkdir(root);
    await writeFile(join(root, "skills"), "x");
    await expect(initMemoryFolder(root)).rejects.toMatchObject({
      code: "memory-path-not-directory",
      file: join(root, "skills"),
    });
    expect(await readdir(root)).toEqual(["skills"]);
  });

  it("keeps files inside existing subfolders and a README it did not write", async () => {
    const root = join(dir, "vault");
    await mkdir(join(root, "inbox"), { recursive: true });
    await writeFile(join(root, "inbox", ".gitkeep"), "");
    await writeFile(join(root, "inbox", "note.md"), "n\n");
    await writeFile(join(root, "README.md"), "");
    await initMemoryFolder(root);
    await initMemoryFolder(root);
    expect(await readFile(join(root, "README.md"), "utf8")).toBe("");
    expect((await readdir(join(root, "inbox"))).sort()).toEqual([".gitkeep", "note.md"]);
    expect(await readFile(join(root, "inbox", "note.md"), "utf8")).toBe("n\n");
  });

  it("refuses a path whose parent is a file and creates nothing", async () => {
    const parent = join(dir, "parent.txt");
    await writeFile(parent, "x");
    await expect(initMemoryFolder(join(parent, "memory"))).rejects.toMatchObject({
      code: "memory-path-not-directory",
    });
    expect(await readdir(dir)).toEqual(["parent.txt"]);
    expect(await readFile(parent, "utf8")).toBe("x");
  });

  it("refuses when a subfolder name is a file, leaving the other entries absent", async () => {
    const root = join(dir, "memory");
    await mkdir(root);
    await writeFile(join(root, "bots"), "x");
    await expect(initMemoryFolder(root)).rejects.toBeInstanceOf(ConfigError);
    expect((await readdir(root)).sort()).toEqual(["bots"]);
  });
});
