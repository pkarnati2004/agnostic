import type { MemoryFile, MemoryFileResponse, MemoryFilesResponse } from "@agnostic/core";

export const ROOT = "/Users/me/agnostic-memory";

function file(path: string, folder: MemoryFile["folder"]): MemoryFile {
  return { path, folder, size: 12, modifiedAt: "2026-12-10T08:00:00.000Z" };
}

/** The six files of the chunk 1 listing, in the daemon's order. */
export const SIX: MemoryFilesResponse = {
  root: ROOT,
  files: [
    file("inbox/a.md", "inbox"),
    file("inbox/sub/b.md", "inbox"),
    file("projects/petal.md", "projects"),
    file("bots/daily.md", "bots"),
    file("skills/x/SKILL.md", "skills"),
    file("README.md", "root"),
  ],
};

export function fileAnswer(
  path: string,
  text = `# ${path}\n\nline one\nline two`,
): MemoryFileResponse {
  return { root: ROOT, path, text, size: text.length, modifiedAt: "2026-12-10T08:00:00.000Z" };
}
