import { chmod, mkdtemp, writeFile } from "node:fs/promises";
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

const API = "apiapiapi2";
const WEB = "webwebweb2";

function remote(name: string, repos: Connection["repos"]): Connection {
  return { name, kind: "remote", url: "https://example.com/mcp", headers: {}, repos };
}

function serverNamed(name: string) {
  return ConnectionsFileSchema.safeParse({ servers: { [name]: { url: "https://example.com" } } });
}

describe("readConnections and file mode", () => {
  it("reads a 0600 file and a looser one alike: the writer owns the mode, not the reader", async () => {
    const dir = await mkdtemp(join(tmpdir(), "agn-connection-edges-"));
    const path = join(dir, "mcp.yaml");
    await writeFile(path, "servers:\n  a:\n    url: https://example.com\n", "utf8");
    await chmod(path, 0o600);
    const strict = await readConnections(path);
    await chmod(path, 0o644);
    expect(await readConnections(path)).toEqual(strict);
    expect(strict.map((connection) => connection.name)).toEqual(["a"]);
  });

  it("reads an empty file and a file holding only a comment as no connections", async () => {
    const dir = await mkdtemp(join(tmpdir(), "agn-connection-edges-"));
    const path = join(dir, "mcp.yaml");
    await writeFile(path, "# agn connections\n", "utf8");
    expect(await readConnections(path)).toEqual([]);
  });
});

describe("repos", () => {
  it("refuses all mixed into a list and any bare string but all", () => {
    const entry = (repos: unknown) =>
      ConnectionsFileSchema.safeParse({ servers: { a: { url: "https://example.com", repos } } });
    expect(entry(["all", API]).success).toBe(false);
    expect(entry([API, "all"]).success).toBe(false);
    expect(entry("everything").success).toBe(false);
    expect(entry(API).success).toBe(false);
    expect(entry([]).success).toBe(true);
  });

  it("lists a connection once for a repo whose id the list names twice", () => {
    const picked = connectionsFor([remote("dup", [API, API])], { repoId: API, names: [] });
    expect(picked.map((connection) => connection.name)).toEqual(["dup"]);
  });
});

describe("server names", () => {
  it("accepts a name of 1 to 64 characters that starts with a letter or digit", () => {
    for (const name of ["a", "9", "a-b_c", "A1", "a".repeat(64)]) {
      expect(serverNamed(name).success, name).toBe(true);
    }
  });

  it("refuses an empty name, a leading - or _, 65 characters, a dot, a space and a slash", () => {
    for (const name of ["", "-a", "_a", "a".repeat(65), "a.b", "a b", "a/b", "é"]) {
      expect(serverNamed(name).success, name).toBe(false);
    }
  });
});

describe("connectionsFor", () => {
  const all = [remote("everywhere", "all"), remote("api-only", [API]), remote("nowhere", [])];
  const names = (repoId: string | null, wanted: string[] = []) =>
    connectionsFor(all, { repoId, names: wanted }).map((connection) => connection.name);

  it("gives an unlisted repo only the all connections", () => {
    expect(names("zzzzzzzzzz")).toEqual(["everywhere"]);
    expect(names(WEB)).toEqual(["everywhere"]);
  });

  it("gives no repo and no names the all connections and nothing listed", () => {
    expect(names(null)).toEqual(["everywhere"]);
  });

  it("keeps the file's order and ignores a name that is not a connection", () => {
    expect(names(API, ["nowhere", "missing"])).toEqual(["everywhere", "api-only", "nowhere"]);
  });

  it("answers nothing for no connections", () => {
    expect(connectionsFor([], { repoId: API, names: ["x"] })).toEqual([]);
  });
});

describe("referencedSecrets", () => {
  it("answers nothing for no servers and for servers with only literals", () => {
    expect(referencedSecrets([])).toEqual([]);
    const literal: Connection = {
      name: "a",
      kind: "stdio",
      command: "x",
      args: ["$NOT_A_REFERENCE"],
      env: { A: { kind: "literal", value: "$NOT_A_REFERENCE_EITHER" } },
      repos: [],
    };
    expect(referencedSecrets([literal])).toEqual([]);
  });

  it("collects across env and headers of several servers, each name once", () => {
    const stdio: Connection = {
      name: "s",
      kind: "stdio",
      command: "x",
      args: [],
      env: { A: { kind: "env", name: "ONE" }, B: { kind: "env", name: "TWO" } },
      repos: "all",
    };
    const web: Connection = {
      ...remote("w", [API]),
      kind: "remote",
      url: "https://example.com",
      headers: { X: { kind: "env", name: "TWO" }, Y: { kind: "env", name: "THREE" } },
    };
    expect(referencedSecrets([stdio, web, stdio])).toEqual(["ONE", "TWO", "THREE"]);
  });
});
