import { z } from "zod";
import { MemoryPathSchema } from "./config-api.js";
import type { MemoryInitResult } from "./memory-folder.js";

/** No path is the default folder in the user's home. */
export const MemoryInitRequestSchema = z.strictObject({ path: MemoryPathSchema.optional() });

export type MemoryInitRequest = z.infer<typeof MemoryInitRequestSchema>;

/** `previous` is the path config held before this call, so the CLI can say what it replaced. */
export type MemoryInitResponse = MemoryInitResult & { previous: string | null };
