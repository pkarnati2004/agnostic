import { mkdir, stat, writeFile } from "node:fs/promises";
import { ConfigError } from "./error.js";
import { MEMORY_SUBFOLDERS, memoryPaths } from "./memory-paths.js";

export type MemoryWrite = { file: string; action: "created" | "kept" };
export type MemoryInitResult = { path: string; writes: MemoryWrite[] };

export const MEMORY_README = `# agnostic memory

agnostic reads this folder of Markdown files and names it in the prompt of every repo task it starts.
The files are yours: edit, move and delete them in any editor.

- \`inbox/\`: the only place an agent may write. It adds new files here; you move what is worth keeping.
- \`projects/<repo name>.md\`: notes for one repo, added to the prompt of that repo's tasks. Create the folder when you want it.
- \`bots/\`: bot definitions.
- \`skills/\`: skills, one folder each, in the Agent Skills format.

Agents may read anything here and write only new files under \`inbox/\`. This is an instruction
in the prompt, not a sandbox: the agent's own permission settings are the second rule.

See \`agn memory --help\`.
`;

/**
 * Creates the root and the three subfolders and writes the README only when absent. Nothing that
 * exists is changed, and a path that is a file is refused before anything is written.
 */
export async function initMemoryFolder(root: string): Promise<MemoryInitResult> {
  const paths = memoryPaths(root);
  const folders = [root, ...MEMORY_SUBFOLDERS.map((name) => paths[name])];
  for (const folder of folders) {
    await refuseNonDirectory(folder);
  }
  const writes: MemoryWrite[] = [];
  for (const folder of folders) {
    writes.push(entry(folder, await createFolder(folder)));
  }
  writes.push(entry(paths.readme, await createReadme(paths.readme)));
  return { path: root, writes };
}

async function refuseNonDirectory(folder: string): Promise<void> {
  let isFolder: boolean;
  try {
    isFolder = (await stat(folder)).isDirectory();
  } catch (cause) {
    // ENOTDIR: a parent of the path is a file, which is the same refusal one level up.
    if (errorCode(cause) === "ENOENT") {
      return;
    }
    if (errorCode(cause) !== "ENOTDIR") {
      throw cause;
    }
    isFolder = false;
  }
  if (!isFolder) {
    throw new ConfigError(`${folder} is a file, not a folder`, {
      code: "memory-path-not-directory",
      hint: "Name a folder, or a path where nothing exists yet.",
      file: folder,
    });
  }
}

/** True when this call made the folder; `recursive` answers undefined for one already there. */
async function createFolder(folder: string): Promise<boolean> {
  // mkdir({recursive:true}) returns undefined for an existing directory; the fresh-then-again test pins it.
  return (await mkdir(folder, { recursive: true })) !== undefined;
}

/** "wx" fails on anything already at the path, so a README the user wrote is never replaced. */
async function createReadme(file: string): Promise<boolean> {
  try {
    await writeFile(file, MEMORY_README, { encoding: "utf8", flag: "wx" });
    return true;
  } catch (cause) {
    if (errorCode(cause) === "EEXIST") {
      return false;
    }
    throw cause;
  }
}

function entry(file: string, created: boolean): MemoryWrite {
  return { file, action: created ? "created" : "kept" };
}

/** The errno string (`ENOENT`, `EEXIST`) a failed fs call carries; undefined for any other throw. */
export function errorCode(cause: unknown): unknown {
  return cause instanceof Error && "code" in cause ? cause.code : undefined;
}
