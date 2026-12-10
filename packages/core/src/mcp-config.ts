import { z } from "zod";
import { agPaths } from "./ag-layout.js";
import { readYamlFile } from "./yaml-file.js";

/** A value the file gives: either the text itself, or the name of a variable each agent expands. */
export type McpValue = { kind: "literal"; value: string } | { kind: "env"; name: string };

export type McpServer = { name: string } & (
  | { kind: "stdio"; command: string; args: string[]; env: Record<string, McpValue> }
  | { kind: "remote"; url: string; headers: Record<string, McpValue> }
);

export type McpConfig = { servers: McpServer[] };

/** A bare TOML key and a JSON key at once, so one name works in all three target files. */
export const ServerNameSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/);

const VARIABLE = /^\$([A-Za-z_][A-Za-z0-9_]*)$/;

export const VALUE_HINT = "write the whole value as $NAME and put the rest in the variable";

/**
 * Half a variable is never guessed at: `${NAME}` and `Bearer $TOKEN` would each mean something
 * different in the three target files, and one of them would leak the literal `$`.
 */
const ValueSchema = z
  .string()
  .check((ctx) => {
    if (ctx.value.includes("$") && !VARIABLE.test(ctx.value)) {
      ctx.issues.push({ code: "custom", input: ctx.value, message: VALUE_HINT });
    }
  })
  .transform((value): McpValue => {
    const variable = VARIABLE.exec(value);
    return variable?.[1] === undefined
      ? { kind: "literal", value }
      : { kind: "env", name: variable[1] };
  });

/**
 * One shape with every key optional rather than a union: a union reports both branches' failures
 * for one typo, and the two mistakes worth naming are "both" and "neither". Exported unchecked, so
 * `~/.agnostic/mcp.yaml` can extend it with `repos` and apply the same check and transform.
 */
export const ServerFieldsSchema = z.strictObject({
  command: z.string().min(1).optional(),
  args: z.array(z.string()).optional(),
  env: z.record(z.string().min(1), ValueSchema).optional(),
  url: z.url().optional(),
  headers: z.record(z.string().min(1), ValueSchema).optional(),
});

type ServerFields = z.output<typeof ServerFieldsSchema>;

/** The transport rule as a zod check, for every schema built on `ServerFieldsSchema`. */
export function checkTransport(ctx: z.core.ParsePayload<ServerFields>): void {
  const message = transportProblem(ctx.value);
  if (message !== null) {
    ctx.issues.push({ code: "custom", input: ctx.value, message });
  }
}

/** The checked fields as a server with no name yet; the caller knows the name from the mapping. */
export function toServer(server: ServerFields): DistributiveOmit<McpServer, "name"> {
  return server.command === undefined
    ? { kind: "remote", url: server.url ?? "", headers: server.headers ?? {} }
    : { kind: "stdio", command: server.command, args: server.args ?? [], env: server.env ?? {} };
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

const ServerSchema = ServerFieldsSchema.check(checkTransport).transform(toServer);

/** Only which keys the file set decides this, so the values stay whatever the schema made them. */
function transportProblem(server: {
  command?: unknown;
  args?: unknown;
  env?: unknown;
  url?: unknown;
  headers?: unknown;
}): string | null {
  if (server.command !== undefined && server.url !== undefined) {
    return "a server has command or url, never both";
  }
  if (server.command === undefined && server.url === undefined) {
    return "a server needs a command to run or a url to reach";
  }
  if (server.command === undefined && (server.env !== undefined || server.args !== undefined)) {
    return "a remote server takes headers, not env or args";
  }
  if (server.url === undefined && server.headers !== undefined) {
    return "a command takes env, not headers";
  }
  return null;
}

/** The mapping becomes a list in file order: every target writes the servers the way they are read. */
export const McpConfigSchema: z.ZodType<McpConfig, unknown> = z
  .strictObject({
    servers: z.record(ServerNameSchema, ServerSchema),
  })
  .check((ctx) => {
    if (Object.keys(ctx.value.servers).length === 0) {
      ctx.issues.push({
        code: "custom",
        input: ctx.value,
        message: "servers is empty; delete the file or name a server",
      });
    }
  })
  .transform((file) => ({
    servers: Object.entries(file.servers).map(([name, server]) => ({ name, ...server })),
  }));

/** Null when the repo does not declare any servers; a `ConfigError` when the file is unusable. */
export function readMcpConfig(repoPath: string): Promise<McpConfig | null> {
  const file = agPaths(repoPath).mcpYaml;
  return readYamlFile(file, McpConfigSchema, `Fix ${file}; see docs/mcp.md`);
}
