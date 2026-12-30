import {
  type AddConnectionRequest,
  type Connection,
  type ConnectionRow,
  ConnectionsFileSchema,
  type HarnessId,
  looksLikeSecret,
  type McpValue,
  readConnections,
  referencedSecrets,
  writeYamlFile,
} from "@agnostic/core";
import { mcpRunTargets } from "@agnostic/registry";
import { z } from "zod";
import type { DaemonContext } from "./app.js";
import { DaemonError, requestInvalid } from "./error.js";
import type { SecretStore } from "./secret-store.js";

const HEADER =
  "agn connections. Values are literal or $NAME; agn secret set NAME stores the value.";

/** The file can name an MCP server's credentials, so only the user may read it. */
const OWNER_ONLY = 0o600;

export async function connectionRows(ctx: DaemonContext): Promise<ConnectionRow[]> {
  const [connections, store, delivery] = await Promise.all([
    readConnections(ctx.paths.mcp),
    ctx.secretStore(),
    deliveryRows(ctx),
  ]);
  return await Promise.all(
    connections.map((connection) => toConnectionRow(connection, store, ctx.env, delivery)),
  );
}

/** Resolves secret presence (store or env) and per-harness delivery support for one connection. */
export async function connectionRow(
  ctx: DaemonContext,
  connection: Connection,
): Promise<ConnectionRow> {
  const [store, delivery] = await Promise.all([ctx.secretStore(), deliveryRows(ctx)]);
  return await toConnectionRow(connection, store, ctx.env, delivery);
}

async function toConnectionRow(
  connection: Connection,
  store: SecretStore,
  env: Record<string, string>,
  delivery: ConnectionRow["delivery"],
): Promise<ConnectionRow> {
  const secrets = await Promise.all(
    referencedSecrets([connection]).map(async (name) => ({
      name,
      set: (await store.get(name)) !== null || Boolean(env[name]),
    })),
  );
  return { ...connection, secrets, delivery };
}

async function deliveryRows(ctx: DaemonContext): Promise<ConnectionRow["delivery"]> {
  const supported = new Set<HarnessId>(mcpRunTargets().map((row) => row.harness));
  const { harnesses } = await ctx.detection.current();
  const rows: ConnectionRow["delivery"] = [];
  const seen = new Set<HarnessId>();
  for (const harness of supported) {
    rows.push({ harness, available: true });
    seen.add(harness);
  }
  for (const report of harnesses) {
    if (report.path !== null && !seen.has(report.harness)) {
      rows.push({ harness: report.harness, available: false });
      seen.add(report.harness);
    }
  }
  return rows;
}

/** Rewrites the whole file, owner-only. */
async function writeConnections(ctx: DaemonContext, connections: Connection[]): Promise<void> {
  const servers = Object.fromEntries(connections.map((c) => [c.name, fileEntry(c)]));
  await writeYamlFile(ctx.paths.mcp, { servers }, HEADER, OWNER_ONLY);
}

/** Read through the file's own schema, so a request and a hand edit obey the same rules. */
export async function addConnection(
  ctx: DaemonContext,
  request: AddConnectionRequest,
): Promise<Connection> {
  const { name, repos, ...server } = request;
  const entry = repos === undefined ? server : { ...server, repos: repoIds(ctx, repos) };
  const parsed = ConnectionsFileSchema.safeParse({ servers: { [name]: entry } });
  if (!parsed.success) {
    throw requestInvalid(withoutServerPrefix(parsed.error));
  }
  const [connection] = parsed.data.connections;
  if (connection === undefined) {
    throw new Error("a one-server file parsed to no connection");
  }
  // Only the new server: a literal the user hand-wrote into another entry is theirs to keep.
  refuseLiteralSecret(connection);
  const current = await readConnections(ctx.paths.mcp);
  if (current.some((existing) => existing.name === name)) {
    throw new DaemonError(`a connection named ${name} already exists`, {
      code: "connection-exists",
      hint: `Run \`agn connect remove ${name}\` first, or pick another name.`,
    });
  }
  await writeConnections(ctx, [...current, connection]);
  return connection;
}

export async function removeConnection(ctx: DaemonContext, name: string): Promise<Connection> {
  const current = await readConnections(ctx.paths.mcp);
  const removed = current.find((connection) => connection.name === name);
  if (removed === undefined) {
    throw new DaemonError(`no connection named ${name}`, {
      code: "connection-not-found",
      hint: "Run `agn connect list` to see the connections.",
    });
  }
  await writeConnections(
    ctx,
    current.filter((connection) => connection !== removed),
  );
  return removed;
}

/**
 * Each id is checked against the ledger, so the file never lists a repo agn does not know. The
 * request schema takes whole ids only; the CLI resolves prefixes and names before it sends.
 */
function repoIds(ctx: DaemonContext, repos: "all" | string[]): "all" | string[] {
  if (repos === "all") {
    return repos;
  }
  for (const id of repos) {
    if (ctx.ledger.repos.get(id) === null) {
      throw new DaemonError(`no repo matches "${id}"`, {
        code: "repo-not-found",
        hint: "Run `agn repos` to see the ids.",
      });
    }
  }
  return [...new Set(repos)];
}

/** The request names one server, so `servers.<name>.` would name a key the user never sent. */
function withoutServerPrefix(error: z.ZodError): z.ZodError {
  return new z.ZodError(
    error.issues.map((issue) =>
      issue.path[0] === "servers" ? { ...issue, path: issue.path.slice(2) } : issue,
    ),
  );
}

/**
 * Names the server and the key, never the value: the refusal is printed and logged. Like sync's
 * `secretIn`, it checks env and header values only, not `url` userinfo or query values.
 */
function refuseLiteralSecret(connection: Connection): void {
  const values = connection.kind === "stdio" ? connection.env : connection.headers;
  for (const [key, value] of Object.entries(values)) {
    if (value.kind === "literal" && looksLikeSecret(value.value)) {
      throw new DaemonError(`${connection.name} ${key} looks like a secret`, {
        code: "connection-literal-secret",
        hint: "Run `agn secret set NAME`, then write the value as $NAME.",
      });
    }
  }
}

/** The file's own shape: keys at their default are left out, so a hand edit reads the same. */
function fileEntry(connection: Connection): Record<string, unknown> {
  const entry: Record<string, unknown> =
    connection.kind === "stdio"
      ? {
          command: connection.command,
          ...(connection.args.length === 0 ? {} : { args: connection.args }),
          ...nonEmpty("env", connection.env),
        }
      : { url: connection.url, ...nonEmpty("headers", connection.headers) };
  if (connection.repos === "all" || connection.repos.length > 0) {
    entry.repos = connection.repos;
  }
  return entry;
}

function nonEmpty(key: string, values: Record<string, McpValue>): Record<string, unknown> {
  const entries = Object.entries(values);
  return entries.length === 0
    ? {}
    : { [key]: Object.fromEntries(entries.map(([name, value]) => [name, fileValue(value)])) };
}

function fileValue(value: McpValue): string {
  return value.kind === "env" ? `$${value.name}` : value.value;
}
