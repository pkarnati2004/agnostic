import { homedir } from "node:os";
import { join } from "node:path";

/** What `agn memory init` creates; `projects/` is the user's to make, so it is not here. */
export const MEMORY_SUBFOLDERS = ["inbox", "bots", "skills"] as const;

export type MemoryPaths = {
  root: string;
  inbox: string;
  bots: string;
  skills: string;
  projects: string;
  readme: string;
};

export function memoryPaths(root: string): MemoryPaths {
  return {
    root,
    inbox: join(root, "inbox"),
    bots: join(root, "bots"),
    skills: join(root, "skills"),
    projects: join(root, "projects"),
    readme: join(root, "README.md"),
  };
}

/** What a run may touch: everything under `readable`, new files under `writable` only. */
export type MemoryAccess = { readable: string; writable: string };

export function memoryAccess(root: string): MemoryAccess {
  return { readable: root, writable: memoryPaths(root).inbox };
}

/** `<root>/projects/<repoName>`, or null when the name would leave `projects/`. */
export function projectMemoryFolder(root: string, repoName: string): string | null {
  if (repoName === "" || repoName === "." || repoName === ".." || /[/\\]/.test(repoName)) {
    return null;
  }
  return join(memoryPaths(root).projects, repoName);
}

/** `<root>/projects/<repoName>/context.md`, or null when the name would leave `projects/`. */
export function projectContextFile(root: string, repoName: string): string | null {
  const folder = projectMemoryFolder(root, repoName);
  return folder === null ? null : join(folder, "context.md");
}

/** `<root>/projects/<repoName>.md`, or null when the name would leave `projects/`. */
export function projectMemoryFile(root: string, repoName: string): string | null {
  if (repoName === "" || repoName === "." || repoName === ".." || /[/\\]/.test(repoName)) {
    return null;
  }
  return join(memoryPaths(root).projects, `${repoName}.md`);
}

/** Visible on purpose: the user opens it in an editor or a vault picker, and `~/.agnostic` hides. */
export function defaultMemoryPath(home: string = homedir()): string {
  return join(home, "agnostic-memory");
}
