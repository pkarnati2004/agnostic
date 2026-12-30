import { randomBytes } from "node:crypto";
import type { Client } from "@agnostic/core";
import type { Ledger } from "@agnostic/ledger";
import type { MiddlewareHandler } from "hono";
import { tokenDigest, tokenMatches } from "./auth.js";
import { DaemonError } from "./error.js";

const CLIENT_TOKEN_BYTES = 32;
const CLIENT_TOKEN_PREFIX = "agnc_";

export type ClientEnv = { Variables: { client: Client } };

/** Generates a new client bearer token and its SHA-256 hex digest (the raw token is never stored). */
export function generateClientToken(): { token: string; tokenDigest: string } {
  const token = `${CLIENT_TOKEN_PREFIX}${randomBytes(CLIENT_TOKEN_BYTES).toString("hex")}`;
  return { token, tokenDigest: tokenDigest(token).toString("hex") };
}

/**
 * Authenticates `/mcp` requests against active client token digests using constant-time compares.
 * Main daemon tokens, unknown tokens, and revoked tokens all receive an indistinguishable 401.
 */
export function clientAuth(ledger: Ledger): MiddlewareHandler<ClientEnv> {
  return async (c, next) => {
    const header = c.req.header("authorization") ?? "";
    const presented = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
    if (presented === "") {
      throw unauthorizedClient();
    }
    const active = ledger.clients.listActive();
    let matched: Client | null = null;
    for (const row of active) {
      const expected = Buffer.from(row.tokenDigest, "hex");
      if (expected.length === 32 && tokenMatches(presented, expected)) {
        const { tokenDigest: _digest, ...client } = row;
        matched = client;
      }
    }
    if (matched === null) {
      throw unauthorizedClient();
    }
    const now = new Date().toISOString();
    ledger.clients.touch(matched.id, now);
    c.set("client", { ...matched, lastUsedAt: now });
    return next();
  };
}

function unauthorizedClient(): DaemonError {
  return new DaemonError("this request carries no valid agn client token", {
    code: "unauthorized",
    hint: "Create a client token with `agn mcp clients add <name>` and pass it as a Bearer token.",
  });
}
