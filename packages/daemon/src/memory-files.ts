import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, sep } from "node:path";
import {
  errorCode,
  type MemoryFile,
  type MemoryFileResponse,
  type MemoryFilesResponse,
  type MemoryFolder,
} from "@agnostic/core";
import type { DaemonContext } from "./app.js";
import { readDaemonConfig } from "./daemon-config.js";
import { DaemonError } from "./error.js";

/** The page shows a file's text whole; a file this large is not notes, and is refused. */
export const MEMORY_FILE_MAX_BYTES = 1_048_576;

const FOLDER_ORDER: readonly MemoryFolder[] = ["inbox", "projects", "bots", "skills", "root"];
const SUBFOLDERS = ["inbox", "projects", "bots", "skills"] as const;
const UNREADABLE = new Set<unknown>(["ENOENT", "ENOTDIR", "EACCES", "ELOOP", "ENAMETOOLONG"]);

/**
 * Every `*.md` under the root, in the response's group order. Dot entries and `node_modules` are
 * skipped, and an entry that vanishes or cannot be read mid-walk is left out rather than failing
 * the list.
 */
export async function listMemoryFiles(ctx: DaemonContext): Promise<MemoryFilesResponse> {
  const root = await memoryRoot(ctx);
  const realRoot = await unlessUnreadable(realpath(root));
  if (realRoot === null) {
    return { root, files: [] };
  }
  const files: MemoryFile[] = [];
  for (const path of await markdownPaths(root, realRoot, "")) {
    const info = await unlessUnreadable(stat(join(root, path)));
    if (info === null) {
      continue;
    }
    files.push({
      path,
      folder: folderOf(path),
      size: info.size,
      modifiedAt: info.mtime.toISOString(),
    });
  }
  files.sort(
    (a, b) =>
      FOLDER_ORDER.indexOf(a.folder) - FOLDER_ORDER.indexOf(b.folder) || compare(a.path, b.path),
  );
  return { root, files };
}

/** One Markdown file's text, after the path check; the listing's rules decide what is a file. */
export async function readMemoryFile(
  ctx: DaemonContext,
  path: string,
): Promise<MemoryFileResponse> {
  const root = await memoryRoot(ctx);
  const file = await resolveMemoryPath(root, path);
  const info = await unlessUnreadable(stat(file));
  if (info === null || !info.isFile() || !isListed(path)) {
    throw notFound(root, path);
  }
  if (info.size > MEMORY_FILE_MAX_BYTES) {
    throw new DaemonError(`${path} is ${info.size} bytes; agn shows files up to 1 MiB`, {
      code: "memory-file-too-large",
      hint: `Open ${file} in an editor.`,
    });
  }
  const text = await unlessUnreadable(readFile(file, "utf8"));
  if (text === null) {
    throw notFound(root, path);
  }
  return { root, path, text, size: info.size, modifiedAt: info.mtime.toISOString() };
}

/**
 * The one check on a path the page sends: relative, no `..` segment or NUL byte, and inside the
 * root once every link is followed, so a link out of the folder is refused like `../`.
 */
export async function resolveMemoryPath(root: string, path: string): Promise<string> {
  if (isAbsolute(path) || path.includes("\0") || path.split(/[/\\]/).includes("..")) {
    throw outside(root, path);
  }
  const realRoot = await unlessUnreadable(realpath(root));
  const file = await unlessUnreadable(realpath(join(root, path)));
  if (realRoot === null || file === null) {
    throw notFound(root, path);
  }
  if (file !== realRoot && !isInside(realRoot, file)) {
    throw outside(root, path);
  }
  return file;
}

async function memoryRoot(ctx: DaemonContext): Promise<string> {
  const root = (await readDaemonConfig(ctx.paths)).memory.path;
  if (root === null) {
    throw new DaemonError("no memory folder is set, so there are no files to read", {
      code: "memory-not-set",
      hint: "Run `agn memory init [path]` to make or adopt one.",
    });
  }
  return root;
}

/**
 * Relative paths with `/` separators. Linked folders are not followed; a linked `.md` file is
 * listed when its target is a regular file inside the root, the same file `readMemoryFile` reads.
 */
async function markdownPaths(root: string, realRoot: string, prefix: string): Promise<string[]> {
  const entries = await unlessUnreadable(readdir(join(root, prefix), { withFileTypes: true }));
  const paths: string[] = [];
  for (const entry of entries ?? []) {
    // Obsidian's `.obsidian/`, `.git/` and agn's own temp files all start with a dot.
    if (entry.name.startsWith(".") || entry.name === "node_modules") {
      continue;
    }
    const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      paths.push(...(await markdownPaths(root, realRoot, path)));
    } else if (!entry.name.endsWith(".md")) {
    } else if (
      entry.isFile() ||
      (entry.isSymbolicLink() && (await linksInside(realRoot, root, path)))
    ) {
      paths.push(path);
    }
  }
  return paths;
}

async function linksInside(realRoot: string, root: string, path: string): Promise<boolean> {
  const target = await unlessUnreadable(realpath(join(root, path)));
  if (target === null || !isInside(realRoot, target)) {
    return false;
  }
  return (await unlessUnreadable(stat(target)))?.isFile() === true;
}

function isInside(realRoot: string, file: string): boolean {
  return file.startsWith(realRoot + sep);
}

/** A path that is gone, unreadable, looping or too long reads as absent: null, not a 500. */
async function unlessUnreadable<T>(read: Promise<T>): Promise<T | null> {
  try {
    return await read;
  } catch (cause) {
    if (UNREADABLE.has(errorCode(cause))) {
      return null;
    }
    throw cause;
  }
}

function folderOf(path: string): MemoryFolder {
  const [first, ...rest] = path.split("/");
  const folder = SUBFOLDERS.find((name) => name === first);
  return folder === undefined || rest.length === 0 ? "root" : folder;
}

/** What the listing would show: a `.md` name with no dot-named segment. */
function isListed(path: string): boolean {
  const segments = path.split(/[/\\]/);
  return path.endsWith(".md") && segments.every((segment) => !segment.startsWith("."));
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function outside(root: string, path: string): DaemonError {
  return new DaemonError(`${path} is not a path inside the memory folder ${root}`, {
    code: "memory-path-outside",
    hint: "Pass a path relative to the memory folder, such as inbox/notes.md.",
  });
}

function notFound(root: string, path: string): DaemonError {
  return new DaemonError(`no Markdown file ${path} in the memory folder ${root}`, {
    code: "memory-file-not-found",
    hint: "Refresh the file list; the file may have moved or been deleted.",
  });
}
