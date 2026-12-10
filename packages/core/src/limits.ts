import { z } from "zod";
import { ConnectionReposSchema } from "./connection.js";

// Harness-agnostic: each registry row maps these to its own flags.
export const PermissionModeSchema = z.enum(["default", "edits", "full"]);
export type PermissionMode = z.infer<typeof PermissionModeSchema>;

/** What a bot (or a client) may do; every allowance is off unless the user turns it on. */
export const LimitsSchema = z.strictObject({
  repos: ConnectionReposSchema.default("all"),
  maxRunning: z.number().int().min(0).default(2),
  permissionMode: PermissionModeSchema.default("default"),
  allowIgnoreBudget: z.boolean().default(false),
  allowSkipTests: z.boolean().default(false),
  allowPush: z.boolean().default(false),
  allowPr: z.boolean().default(false),
});
export type Limits = z.infer<typeof LimitsSchema>;

/** A requested mode may equal or lower the ceiling: default < edits < full. */
export function permissionWithin(requested: PermissionMode, ceiling: PermissionMode): boolean {
  const order = PermissionModeSchema.options;
  return order.indexOf(requested) <= order.indexOf(ceiling);
}
