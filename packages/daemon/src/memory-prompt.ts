import {
  isDirectory,
  type MemoryPromptInput,
  memoryAccess,
  projectMemoryFile,
  type Repo,
  readTextFile,
} from "@agnostic/core";
import type { DaemonContext } from "./app.js";
import { readDaemonConfig } from "./daemon-config.js";

/**
 * Read per launch, like the rest of the prompt, so a folder set or a note edited since the last
 * task counts on the next one. Null when no path is set or the folder is not on disk; the project
 * body is read verbatim.
 */
export async function memoryPromptInput(
  ctx: DaemonContext,
  repo: Repo,
): Promise<MemoryPromptInput | null> {
  // An invalid config.yaml fails the launch on purpose: budget-guard.ts already reads it on this
  // path, and swallowing the error here would drop the memory write rule without a word.
  const root = (await readDaemonConfig(ctx.paths)).memory.path;
  if (root === null || !(await isDirectory(root))) {
    return null;
  }
  const access = memoryAccess(root);
  // The home repo is agn's own, not a project, so a home run reads no project notes.
  const file = repo.kind === "home" ? null : projectMemoryFile(root, repo.name);
  const body = file === null ? null : await readProjectNote(file);
  return {
    root: access.readable,
    inbox: access.writable,
    project: file === null || body === null ? null : { file, body },
  };
}

/** The note is optional: a directory or an unreadable file at its path is no note, not a failed launch. */
async function readProjectNote(file: string): Promise<string | null> {
  try {
    return await readTextFile(file);
  } catch {
    return null;
  }
}
