import { z } from "zod";
import { type Connection, ConnectionReposSchema } from "./connection.js";
import { ServerNameSchema } from "./mcp-config.js";
import type { HarnessId } from "./profile-id.js";

/** Values stay strings here; the daemon reads them through the file's own schema, `$NAME` rule and all. */
export const AddConnectionRequestSchema = z.strictObject({
  name: ServerNameSchema,
  url: z.url().optional(),
  headers: z.record(z.string(), z.string()).optional(),
  command: z.string().min(1).optional(),
  args: z.array(z.string()).optional(),
  env: z.record(z.string(), z.string()).optional(),
  repos: ConnectionReposSchema.optional(),
});

export type AddConnectionRequest = z.infer<typeof AddConnectionRequestSchema>;

/** A connection with each secret it references and each harness it can reach. */
export type ConnectionRow = Connection & {
  secrets: { name: string; set: boolean }[];
  delivery: { harness: HarnessId; available: boolean }[];
};

export type ConnectionsResponse = { connections: ConnectionRow[]; file: string };

export type ConnectionResponse = { connection: ConnectionRow };
