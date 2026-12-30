import {
  isDirectory,
  type MemoryPromptInput,
  memoryAccess,
  projectContextFile,
  projectMemoryFile,
  type Repo,
  readTextFile,
} from "@agnostic/core";
import type { DaemonContext } from "./app.js";
import { readDaemonConfig } from "./daemon-config.js";

/**
 * Read per launch, like the rest of the prompt, so a folder set or a note edited since the last
 * task counts on the next one. Prefers folder-per-project `projects/<repo>/context.md` and falls
 * back to flat `projects/<repo>.md` for existing setups.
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
  const project = repo.kind === "home" ? null : await readProjectContext(root, repo.name);
  return {
    root: access.readable,
    inbox: access.writable,
    project,
  };
}

/** Checks `projects/<repo>/context.md` first, then legacy `projects/<repo>.md`. */
async function readProjectContext(
  root: string,
  repoName: string,
): Promise<{ file: string; body: string } | null> {
  const candidates = [projectContextFile(root, repoName), projectMemoryFile(root, repoName)];
  for (const file of candidates) {
    if (file === null) {
      continue;
    }
    const body = await readProjectNote(file);
    if (body !== null) {
      return { file, body };
    }
  }
  return null;
}

/** The note is optional: a directory or an unreadable file at its path is no note, not a failed launch. */
async function readProjectNote(file: string): Promise<string | null> {
  try {
    return await readTextFile(file);
  } catch {
    return null;
  }
}
