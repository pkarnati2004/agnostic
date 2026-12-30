import { z } from "zod";
import { LimitsSchema } from "./limits.js";

/**
 * Limits enforced by the daemon on an inbound MCP client token. Built on the shared `LimitsSchema`
 * plus `readOnly` (disables all write tools) and `allowBotRun` (gates `agn_bot_run`, off by default).
 */
export const ClientLimitsSchema = LimitsSchema.extend({
  readOnly: z.boolean().default(false),
  allowBotRun: z.boolean().default(false),
});
export type ClientLimits = z.infer<typeof ClientLimitsSchema>;

export const ClientNameSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/);

export type Client = {
  id: string;
  name: string;
  limits: ClientLimits;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
};

export const AddClientRequestSchema = z.strictObject({
  name: ClientNameSchema,
  limits: ClientLimitsSchema.partial().optional(),
});
export type AddClientRequest = z.infer<typeof AddClientRequestSchema>;

/** The one response that carries the client's raw bearer token (shown once on creation). */
export type AddClientResponse = { client: Client; token: string };
export type ClientListResponse = { clients: Client[] };
export type ClientResponse = { client: Client };
