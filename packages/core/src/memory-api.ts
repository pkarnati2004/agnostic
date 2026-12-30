import { z } from "zod";
import { MemoryPathSchema } from "./config-api.js";
import type { MemoryInitResult } from "./memory-folder.js";

/** No path is the default folder in the user's home. */
export const MemoryInitRequestSchema = z.strictObject({ path: MemoryPathSchema.optional() });

export type MemoryInitRequest = z.infer<typeof MemoryInitRequestSchema>;

/** `previous` is the path config held before this call, so the CLI can say what it replaced. */
export type MemoryInitResponse = MemoryInitResult & { previous: string | null };

/** Which part of the folder a file is in; `root` is a file at the top level. */
export type MemoryFolder = "inbox" | "projects" | "bots" | "skills" | "root";

/** `path` is relative to the folder's root, with `/` separators. */
export type MemoryFile = { path: string; folder: MemoryFolder; size: number; modifiedAt: string };

/** Every Markdown file, inbox first, then projects, bots, skills and root; by path within each. */
export type MemoryFilesResponse = { root: string; files: MemoryFile[] };

export type MemoryFileResponse = {
  root: string;
  path: string;
  text: string;
  size: number;
  modifiedAt: string;
};

export const MemoryFileQuerySchema = z.strictObject({ path: z.string().min(1) });

/** Pass `modifiedAt: null` to create a new Markdown file without overwriting an existing one. */
export const WriteMemoryFileRequestSchema = z.strictObject({
  path: z.string().min(1),
  text: z.string(),
  modifiedAt: z.string().min(1).nullable(),
});
export type WriteMemoryFileRequest = z.infer<typeof WriteMemoryFileRequestSchema>;

export const MoveMemoryFileRequestSchema = z.strictObject({
  from: z.string().min(1),
  to: z.string().min(1),
});
export type MoveMemoryFileRequest = z.infer<typeof MoveMemoryFileRequestSchema>;

export type MemoryFileWriteResponse = { file: MemoryFile };
