import { type Client, ClientLimitsSchema } from "@agnostic/core";
import type { Database } from "better-sqlite3";
import { LedgerError, rowInvalid, writeFailure } from "./error.js";

type ClientRow = {
  id: string;
  name: string;
  token_digest: string;
  limits_json: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
};

export type StoredClient = Client & { tokenDigest: string };

export type ClientQueries = {
  insert(row: StoredClient): Client;
  listActive(): StoredClient[];
  list(): Client[];
  getActive(name: string): Client | null;
  revoke(name: string, at?: string): Client;
  touch(id: string, at: string): void;
};

export function createClientQueries(db: Database): ClientQueries {
  const insertStmt = db.prepare(
    `INSERT INTO clients (id, name, token_digest, limits_json, created_at, last_used_at, revoked_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const selectActive = db.prepare(
    "SELECT * FROM clients WHERE revoked_at IS NULL ORDER BY created_at DESC, id DESC",
  );
  const selectAll = db.prepare("SELECT * FROM clients ORDER BY created_at DESC, id DESC");
  const selectActiveByName = db.prepare(
    "SELECT * FROM clients WHERE name = ? AND revoked_at IS NULL",
  );
  const revokeStmt = db.prepare(
    "UPDATE clients SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL",
  );
  const touchStmt = db.prepare("UPDATE clients SET last_used_at = ? WHERE id = ?");

  return {
    insert(row) {
      try {
        insertStmt.run(
          row.id,
          row.name,
          row.tokenDigest,
          JSON.stringify(row.limits),
          row.createdAt,
          row.lastUsedAt,
          row.revokedAt,
        );
      } catch (cause) {
        throw writeFailure(cause, {
          unique: () =>
            new LedgerError(`a client named ${row.name} already exists`, {
              code: "client-exists",
              hint: `Revoke ${row.name} first or pick another name.`,
              cause,
            }),
        });
      }
      const { tokenDigest: _digest, ...client } = row;
      return client;
    },
    listActive() {
      return (selectActive.all() as ClientRow[]).map(toStoredClient);
    },
    list() {
      return (selectAll.all() as ClientRow[]).map(toClient);
    },
    getActive(name) {
      const row = selectActiveByName.get(name) as ClientRow | undefined;
      return row === undefined ? null : toClient(row);
    },
    revoke(name, at = new Date().toISOString()) {
      const row = selectActiveByName.get(name) as ClientRow | undefined;
      if (row === undefined) {
        throw new LedgerError(`no active client named ${name}`, {
          code: "client-not-found",
          hint: "Run `agn mcp clients list` to see the clients.",
        });
      }
      revokeStmt.run(at, row.id);
      return { ...toClient(row), revokedAt: at };
    },
    touch(id, at) {
      touchStmt.run(at, id);
    },
  };
}

function toClient(row: ClientRow): Client {
  const limits = ClientLimitsSchema.safeParse(JSON.parse(row.limits_json) as unknown);
  if (!limits.success) {
    throw rowInvalid("clients", limits.error);
  }
  return {
    id: row.id,
    name: row.name,
    limits: limits.data,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    revokedAt: row.revoked_at,
  };
}

function toStoredClient(row: ClientRow): StoredClient {
  return { ...toClient(row), tokenDigest: row.token_digest };
}
