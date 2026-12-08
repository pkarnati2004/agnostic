import { mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  AddConnectionRequest,
  ConnectionRow,
  DaemonClient,
  RepoListRow,
} from "@agnostic/core";
import { CommanderError } from "commander";
import { describe, expect, it } from "vitest";
import { createTestContext } from "../test-context.js";
import { connectCommand } from "./connect.js";

function repo(id: string, name: string, path = `/work/${name}`): RepoListRow {
  return {
    id,
    path,
    kind: "git",
    name,
    addedAt: "2026-12-08T10:00:00.000Z",
    status: "active",
    testCommand: null,
    pathPresent: true,
  };
}

const LINEAR: ConnectionRow = {
  name: "linear",
  kind: "remote",
  url: "https://mcp.linear.app/mcp",
  headers: { Authorization: { kind: "env", name: "LINEAR_API_KEY" } },
  repos: ["apiapiapi2", "webwebweb2"],
  secrets: [{ name: "LINEAR_API_KEY", set: false }],
  delivery: [],
};

const FILES: ConnectionRow = {
  name: "files",
  kind: "stdio",
  command: "npx",
  args: ["-y", "files"],
  env: {},
  repos: "all",
  secrets: [],
  delivery: [],
};

function run(repos: RepoListRow[], answer: ConnectionRow = LINEAR) {
  const sent: AddConnectionRequest[] = [];
  const client: Partial<DaemonClient> = {
    listRepos: () => Promise.resolve({ repos, cursor: 0 }),
    addConnection: (body) => {
      sent.push(body);
      return Promise.resolve({ connection: answer });
    },
    listConnections: () => Promise.resolve({ connections: [LINEAR, FILES], file: "/h/mcp.yaml" }),
    removeConnection: () => Promise.resolve({ connection: answer }),
  };
  const cli = createTestContext({ client });
  const parse = (argv: string[]) => {
    const command = connectCommand(cli.ctx).exitOverride();
    for (const sub of command.commands) {
      sub.exitOverride().configureOutput({ outputError: () => undefined });
    }
    return command.parseAsync(argv, { from: "user" });
  };
  return { cli, sent, parse };
}

describe("agn connect add", () => {
  it("sends a remote server with its headers and resolves --repo names to ids", async () => {
    const { cli, sent, parse } = run([repo("apiapiapi2", "api"), repo("webwebweb2", "web")]);
    await parse([
      "add",
      "linear",
      "--url",
      "https://mcp.linear.app/mcp",
      "--header",
      "Authorization=$LINEAR_API_KEY",
      "--repo",
      "api",
      "--repo",
      "web",
    ]);
    expect(sent).toEqual([
      {
        name: "linear",
        url: "https://mcp.linear.app/mcp",
        headers: { Authorization: "$LINEAR_API_KEY" },
        repos: ["apiapiapi2", "webwebweb2"],
      },
    ]);
    expect(cli.out).toEqual([
      "added linear (remote, repos: api, web)",
      "secret LINEAR_API_KEY: not set; run agn secret set LINEAR_API_KEY",
    ]);
  });

  it("sends a stdio server with each --arg and --env, a value holding = intact", async () => {
    const { sent, parse } = run([], FILES);
    await parse(["add", "files", "--command", "npx", "--arg", "-y", "--arg", "files"]);
    await parse(["add", "files", "--command", "x", "--env", "Q=a=b", "--all-repos"]);
    expect(sent).toEqual([
      { name: "files", command: "npx", args: ["-y", "files"] },
      { name: "files", command: "x", env: { Q: "a=b" }, repos: "all" },
    ]);
  });

  it("resolves a --repo path to the repo registered there", async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), "agn-connect-")));
    const { sent, parse } = run([repo("apiapiapi2", "api", dir)]);
    await parse(["add", "linear", "--url", "https://example.com", "--repo", dir]);
    expect(sent[0]?.repos).toEqual(["apiapiapi2"]);
  });

  it("refuses a repo it cannot find, and --repo with --all-repos, before sending", async () => {
    const { sent, parse } = run([repo("apiapiapi2", "api")]);
    await expect(
      parse(["add", "x", "--url", "https://e.com", "--repo", "nope"]),
    ).rejects.toMatchObject({ code: "repo-not-resolved" });
    await expect(
      parse(["add", "x", "--url", "https://e.com", "--repo", "api", "--all-repos"]),
    ).rejects.toBeInstanceOf(CommanderError);
    expect(sent).toEqual([]);
  });

  it("refuses a header with no = and never prints its value", async () => {
    const { cli, sent, parse } = run([]);
    const error = await parse([
      "add",
      "x",
      "--url",
      "https://e.com",
      "--header",
      "ghp_secretvalue",
    ]).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(CommanderError);
    expect((error as CommanderError).message).not.toContain("ghp_secretvalue");
    expect([...cli.out, ...cli.err].join("\n")).not.toContain("ghp_secretvalue");
    expect(sent).toEqual([]);
  });
});

describe("agn connect list and remove", () => {
  it("prints one row per connection, repos by name, and each secret's state", async () => {
    const { cli, parse } = run([repo("apiapiapi2", "api"), repo("webwebweb2", "web")]);
    await parse(["list"]);
    expect(cli.out).toEqual([
      "name    kind    target                      repos     secrets",
      "linear  remote  https://mcp.linear.app/mcp  api, web  LINEAR_API_KEY missing",
      "files   stdio   npx -y files                all       -",
    ]);
  });

  it("prints the daemon's answer with --json", async () => {
    const { cli, parse } = run([]);
    cli.ctx.json = true;
    await parse(["list"]);
    expect(JSON.parse(cli.out.join("\n"))).toEqual({
      connections: [LINEAR, FILES],
      file: "/h/mcp.yaml",
    });
  });

  it("says which connection it removed", async () => {
    const { cli, parse } = run([]);
    await parse(["remove", "linear"]);
    expect(cli.out).toEqual(["removed linear"]);
  });
});
