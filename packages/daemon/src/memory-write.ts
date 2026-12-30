import { access, mkdir, realpath, rename, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  errorCode,
  type MemoryFileWriteResponse,
  type MoveMemoryFileRequest,
  type WriteMemoryFileRequest,
} from "@agnostic/core";
import type { DaemonContext } from "./app.js";
import { DaemonError } from "./error.js";
import {
  assertRelativePath,
  folderOf,
  isInside,
  isListed,
  MEMORY_FILE_MAX_BYTES,
  memoryRoot,
  notFound,
  outside,
  resolveMemoryPath,
  unlessUnreadable,
} from "./memory-files.js";
import { replaceFile } from "./replace-file.js";

/**
 * Overwrites an existing Markdown file atomically if its `modifiedAt` still matches disk, or
 * creates a new Markdown file when `modifiedAt` is null (refusing with 409 `memory-file-exists`
 * if a file already sits at that path).
 */
export async function writeMemoryFile(
  ctx: DaemonContext,
  req: WriteMemoryFileRequest,
): Promise<MemoryFileWriteResponse> {
  const bytes = Buffer.byteLength(req.text, "utf8");
  if (bytes > MEMORY_FILE_MAX_BYTES) {
    throw new DaemonError(`${req.path} is ${bytes} bytes; agn writes files up to 1 MiB`, {
      code: "memory-file-too-large",
      hint: "Edit larger files directly in your editor.",
    });
  }
  const root = await memoryRoot(ctx);
  if (req.modifiedAt === null) {
    return createMemoryFile(root, req.path, req.text);
  }
  const file = await resolveMemoryPath(root, req.path);
  const info = await unlessUnreadable(stat(file));
  if (info === null || !info.isFile() || !isListed(req.path)) {
    throw notFound(root, req.path);
  }
  if (info.mtime.toISOString() !== req.modifiedAt) {
    throw new DaemonError(`${req.path} changed on disk since you opened it`, {
      code: "memory-file-changed",
      hint: "Refresh the file list or revert your edits to read the latest version.",
    });
  }
  await replaceFile(file, req.text);
  const updated = await stat(file);
  return {
    file: {
      path: req.path,
      folder: folderOf(req.path),
      size: updated.size,
      modifiedAt: updated.mtime.toISOString(),
    },
  };
}

async function createMemoryFile(
  root: string,
  path: string,
  text: string,
): Promise<MemoryFileWriteResponse> {
  assertRelativePath(root, path);
  if (!isListed(path)) {
    throw new DaemonError(`path ${path} must be a Markdown (.md) path inside the memory folder`, {
      code: "request-invalid",
      hint: "Use a relative `.md` path without hidden segments.",
    });
  }
  const target = await resolveNewTarget(root, path);
  await mkdir(dirname(target), { recursive: true });
  try {
    await writeFile(target, text, { encoding: "utf8", flag: "wx" });
  } catch (cause) {
    if (errorCode(cause) === "EEXIST") {
      throw new DaemonError(`${path} already exists`, {
        code: "memory-file-exists",
        hint: "Open the existing file to edit it, or pick a different path.",
      });
    }
    throw cause;
  }
  const created = await stat(target);
  return {
    file: {
      path,
      folder: folderOf(path),
      size: created.size,
      modifiedAt: created.mtime.toISOString(),
    },
  };
}

/**
 * Moves an existing Markdown file to a new relative `.md` path under the memory root, creating
 * missing intermediate directories inside the root. Refuses to overwrite an existing destination.
 */
export async function moveMemoryFile(
  ctx: DaemonContext,
  req: MoveMemoryFileRequest,
): Promise<MemoryFileWriteResponse> {
  const root = await memoryRoot(ctx);
  assertRelativePath(root, req.to);
  if (!isListed(req.to)) {
    throw new DaemonError(
      `destination ${req.to} must be a Markdown (.md) path inside the memory folder`,
      {
        code: "request-invalid",
        hint: "Use a relative `.md` path without hidden segments.",
      },
    );
  }
  const source = await resolveMemoryPath(root, req.from);
  const srcInfo = await unlessUnreadable(stat(source));
  if (srcInfo === null || !srcInfo.isFile() || !isListed(req.from)) {
    throw notFound(root, req.from);
  }
  const target = await resolveNewTarget(root, req.to);
  const exists = await access(target).then(
    () => true,
    () => false,
  );
  if (exists) {
    throw new DaemonError(`${req.to} already exists`, {
      code: "memory-file-exists",
      hint: "Pick another name or folder; agn never overwrites an existing file on move.",
    });
  }
  await mkdir(dirname(target), { recursive: true });
  await rename(source, target);
  const moved = await stat(target);
  return {
    file: {
      path: req.to,
      folder: folderOf(req.to),
      size: moved.size,
      modifiedAt: moved.mtime.toISOString(),
    },
  };
}

async function resolveNewTarget(root: string, relPath: string): Promise<string> {
  const realRoot = await unlessUnreadable(realpath(root));
  if (realRoot === null) {
    throw notFound(root, relPath);
  }
  const segments = relPath.split("/").filter(Boolean);
  let probe = root;
  let lastReal = realRoot;
  let remainingIndex = 0;
  for (let i = 0; i < segments.length - 1; i += 1) {
    probe = join(probe, segments[i] as string);
    const resolved = await unlessUnreadable(realpath(probe));
    if (resolved === null) {
      break;
    }
    if (resolved !== realRoot && !isInside(realRoot, resolved)) {
      throw outside(root, relPath);
    }
    lastReal = resolved;
    remainingIndex = i + 1;
  }
  return join(lastReal, ...segments.slice(remainingIndex));
}
