import type { MemoryFile, MemoryFolder } from "@agnostic/core";

export type MemoryGroup = { folder: MemoryFolder; label: string; files: MemoryFile[] };

const GROUPS: { folder: MemoryFolder; label: string }[] = [
  { folder: "inbox", label: "Inbox" },
  { folder: "projects", label: "Projects" },
  { folder: "bots", label: "Bots" },
  { folder: "skills", label: "Skills" },
  { folder: "root", label: "Root" },
];

/**
 * The list in the daemon's group order, keeping its order within each group. The group is the
 * daemon's `folder`, never read off the path. A group with no file is left out.
 */
export function groupFiles(files: MemoryFile[]): MemoryGroup[] {
  return GROUPS.map((group) => ({
    ...group,
    files: files.filter((file) => file.folder === group.folder),
  })).filter((group) => group.files.length > 0);
}
