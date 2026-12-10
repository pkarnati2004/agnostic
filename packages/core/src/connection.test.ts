import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  type Connection,
  ConnectionsFileSchema,
  connectionsFor,
  readConnections,
  referencedSecrets,
} from "./connection.js";
import { ConfigError } from "./error.js";

const API = "apiapiapi2";
const WEB = "webwebweb2";

async function file(contents?: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "agn-connection-"));
  const path = join(dir, "mcp.yaml");
  if (contents !== undefined) {
    await writeFile(path, contents, "utf8");
  }
  return path;
}

function remote(name: string, repos: Connection["repos"]): Extract<Connection, { kind: "remote" }> {
  return { name, kind: "remote", url: "https://example.com/mcp", headers: {}, repos };
}

describe("ConnectionsFileSchema", () => {
  it("reads a server with repos and one without, which reaches no repo", () => {
    const parsed = ConnectionsFileSchema.parse({
      servers: {
        linear: {
          url: "https://mcp.linear.app/mcp",
          headers: { Authorization: "$LINEAR_API_KEY" },
          repos: [API, WEB],
        },
        files: { command: "npx", args: ["-y", "files"], env: { ROOT: "/tmp" } },
        everywhere: { url: "https://example.com/mcp", repos: "all" },
      },
    });
    expect(parsed.connections).toEqual([
      {
        name: "linear",
        kind: "remote",
        url: "https://mcp.linear.app/mcp",
        headers: { Authorization: { kind: "env", name: "LINEAR_API_KEY" } },
        repos: [API, WEB],
      },
      {
        name: "files",
        kind: "stdio",
        command: "npx",
        args: ["-y", "files"],
        env: { ROOT: { kind: "literal", value: "/tmp" } },
        repos: [],
      },
      {
        name: "everywhere",
        kind: "remote",
        url: "https://example.com/mcp",
        headers: {},
        repos: "all",
      },
    ]);
  });

  it("allows an empty file and an empty servers key", () => {
    expect(ConnectionsFileSchema.parse({}).connections).toEqual([]);
    expect(ConnectionsFileSchema.parse({ servers: null }).connections).toEqual([]);
    expect(ConnectionsFileSchema.parse({ servers: {} }).connections).toEqual([]);
  });

  it("refuses an unknown key, half a variable and a server with both transports", () => {
    const bad = [
      { servers: { a: { url: "https://example.com", reach: "all" } } },
      { servers: { a: { url: "https://example.com", headers: { A: "Bearer $TOKEN" } } } },
      { servers: { a: { url: "https://example.com", command: "x" } } },
      { servers: { a: { url: "https://example.com", repos: ["not-an-id"] } } },
      { servers: {}, extra: true },
    ];
    for (const value of bad) {
      expect(ConnectionsFileSchema.safeParse(value).success).toBe(false);
    }
  });
});

describe("readConnections", () => {
  it("answers no connections when the file is absent", async () => {
    expect(await readConnections(await file())).toEqual([]);
  });

  it("throws a ConfigError naming the file for a key it does not know", async () => {
    const path = await file("servers:\n  a:\n    url: https://example.com\n    repoz: all\n");
    const error = await readConnections(path).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(ConfigError);
    expect((error as ConfigError).file).toBe(path);
    expect((error as ConfigError).message).toContain(path);
  });
});

describe("connectionsFor", () => {
  const all = [remote("everywhere", "all"), remote("api-only", [API]), remote("nowhere", [])];

  it("gives a repo task the connections for every repo and the ones listing its repo", () => {
    const names = (repoId: string) =>
      connectionsFor(all, { repoId, names: [] }).map((connection) => connection.name);
    expect(names(API)).toEqual(["everywhere", "api-only"]);
    expect(names(WEB)).toEqual(["everywhere"]);
  });

  it("gives a bot the connections it names, whatever their repos say", () => {
    const picked = connectionsFor(all, { repoId: null, names: ["nowhere"] });
    expect(picked.map((connection) => connection.name)).toEqual(["everywhere", "nowhere"]);
  });
});

describe("referencedSecrets", () => {
  it("names each variable once, in the order the servers first use it", () => {
    const servers: Connection[] = [
      {
        name: "a",
        kind: "stdio",
        command: "x",
        args: [],
        env: {
          B: { kind: "env", name: "TOKEN_B" },
          LITERAL: { kind: "literal", value: "plain" },
          A: { kind: "env", name: "TOKEN_A" },
        },
        repos: [],
      },
      {
        ...remote("b", []),
        headers: {
          X: { kind: "env", name: "TOKEN_A" },
          Y: { kind: "env", name: "TOKEN_C" },
        },
      },
    ];
    expect(referencedSecrets(servers)).toEqual(["TOKEN_B", "TOKEN_A", "TOKEN_C"]);
  });
});
