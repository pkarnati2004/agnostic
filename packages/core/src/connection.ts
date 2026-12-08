import { z } from "zod";
import { IdSchema } from "./id.js";
import {
  checkTransport,
  type McpServer,
  ServerFieldsSchema,
  ServerNameSchema,
  toServer,
} from "./mcp-config.js";
import { readYamlFile } from "./yaml-file.js";

/** `all`, or the ids of the repos whose tasks get the connection. */
export const ConnectionReposSchema = z.union([z.literal("all"), z.array(IdSchema)]);

/** An MCP server the user added once for the machine, and the repos it reaches. */
export type Connection = McpServer & { repos: "all" | string[] };

const ConnectionEntrySchema = ServerFieldsSchema.extend({
  repos: ConnectionReposSchema.optional(),
})
  .check(checkTransport)
  .transform(({ repos, ...server }) => ({ ...toServer(server), repos: repos ?? [] }));

/**
 * `.ag/mcp.yaml`'s shape plus `repos` per server. Unlike a repo's file, an empty one is a machine
 * with no connections yet, not a mistake.
 */
export const ConnectionsFileSchema: z.ZodType<{ connections: Connection[] }, unknown> = z
  .strictObject({ servers: z.record(ServerNameSchema, ConnectionEntrySchema).nullish() })
  .transform((file) => ({
    connections: Object.entries(file.servers ?? {}).map(([name, entry]) => ({ name, ...entry })),
  }));

/** Empty when the file is absent; a `ConfigError` naming the file when it is unusable. */
export async function readConnections(file: string): Promise<Connection[]> {
  const parsed = await readYamlFile(
    file,
    ConnectionsFileSchema,
    `Fix ${file}: each server takes the keys of .ag/mcp.yaml, plus repos (all or a list of repo ids)`,
  );
  return parsed?.connections ?? [];
}

/**
 * What one run may use: a repo task gets the connections whose `repos` is `all` or lists its repo,
 * and a bot gets the ones it names, whatever their `repos` says.
 */
export function connectionsFor(
  all: Connection[],
  scope: { repoId: string | null; names: string[] },
): Connection[] {
  return all.filter(
    (connection) =>
      scope.names.includes(connection.name) ||
      connection.repos === "all" ||
      (scope.repoId !== null && connection.repos.includes(scope.repoId)),
  );
}

/** Every `$NAME` a server list references, each once, in first-seen order. */
export function referencedSecrets(servers: McpServer[]): string[] {
  const names = new Set<string>();
  for (const server of servers) {
    const values = server.kind === "stdio" ? server.env : server.headers;
    for (const value of Object.values(values)) {
      if (value.kind === "env") {
        names.add(value.name);
      }
    }
  }
  return [...names];
}
