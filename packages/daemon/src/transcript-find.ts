import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";

/** Finds the newest `.jsonl` transcript whose basename contains `sessionId`, up to 4 levels deep. */
export async function findTranscriptFile(dir: string, sessionId: string): Promise<string | null> {
  const matches: string[] = [];
  await walk(dir, sessionId, 0, matches);
  if (matches.length === 0) {
    return null;
  }
  if (matches.length === 1) {
    return matches[0] ?? null;
  }
  const dated = await Promise.all(
    matches.map(async (file) => ({
      file,
      mtime: (await stat(file).catch(() => null))?.mtimeMs ?? 0,
    })),
  );
  dated.sort((a, b) => b.mtime - a.mtime);
  return dated[0]?.file ?? null;
}

async function walk(
  dir: string,
  sessionId: string,
  depth: number,
  matches: string[],
): Promise<void> {
  if (depth > 4) {
    return;
  }
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => null);
  if (entries === null) {
    return;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isFile() && entry.name.endsWith(".jsonl") && entry.name.includes(sessionId)) {
      matches.push(full);
    } else if (entry.isDirectory() && !entry.name.startsWith(".")) {
      await walk(full, sessionId, depth + 1, matches);
    }
  }
}
