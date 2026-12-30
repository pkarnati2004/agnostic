import {
  AddClientRequestSchema,
  type AddClientResponse,
  ClientLimitsSchema,
  type ClientListResponse,
  type ClientResponse,
  newId,
} from "@agnostic/core";
import { Hono } from "hono";
import type { DaemonContext } from "../app.js";
import { generateClientToken } from "../client-auth.js";
import { DaemonError, requestInvalid } from "../error.js";
import { requestBody } from "../request-body.js";

/**
 * Main-token-only client management routes. `POST /clients` is the single response that ever
 * returns a raw client token; the ledger stores only its SHA-256 digest.
 */
export function clientRoutes(ctx: DaemonContext): Hono {
  return new Hono()
    .get("/clients", (c) => {
      const body: ClientListResponse = { clients: ctx.ledger.clients.list() };
      return c.json(body);
    })
    .post("/clients", async (c) => {
      const parsed = AddClientRequestSchema.safeParse(await requestBody(c.req.raw));
      if (!parsed.success) {
        throw requestInvalid(parsed.error);
      }
      const limits = ClientLimitsSchema.parse(parsed.data.limits ?? {});
      if (limits.repos !== "all") {
        for (const repoId of limits.repos) {
          if (ctx.ledger.repos.get(repoId) === null) {
            throw new DaemonError(`no repo matches "${repoId}"`, {
              code: "repo-not-found",
              hint: "Run `agn repos` to see registered repo ids.",
            });
          }
        }
      }
      const { token, tokenDigest } = generateClientToken();
      const now = new Date().toISOString();
      const client = ctx.ledger.clients.insert({
        id: newId(),
        name: parsed.data.name,
        tokenDigest,
        limits,
        createdAt: now,
        lastUsedAt: null,
        revokedAt: null,
      });
      const body: AddClientResponse = { client, token };
      return c.json(body, 201);
    })
    .post("/clients/:name/revoke", (c) => {
      const client = ctx.ledger.clients.revoke(c.req.param("name"));
      const body: ClientResponse = { client };
      return c.json(body);
    });
}
