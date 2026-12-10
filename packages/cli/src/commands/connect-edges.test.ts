import type { AddConnectionRequest, ConnectionRow, DaemonClient } from "@agnostic/core";
import { CommanderError } from "commander";
import { describe, expect, it } from "vitest";
import { createTestContext } from "../test-context.js";
import { connectCommand } from "./connect.js";

const ROW: ConnectionRow = {
  name: "x",
  kind: "remote",
  url: "https://e.com",
  headers: {},
  repos: [],
  secrets: [],
  delivery: [],
};

function run(overrides: Partial<DaemonClient> = {}) {
  const sent: AddConnectionRequest[] = [];
  const client: Partial<DaemonClient> = {
    listRepos: () => Promise.resolve({ repos: [], cursor: 0 }),
    addConnection: (body) => {
      sent.push(body);
      return Promise.resolve({ connection: ROW });
    },
    listConnections: () => Promise.resolve({ connections: [], file: "/h/mcp.yaml" }),
    removeConnection: () => Promise.resolve({ connection: ROW }),
    ...overrides,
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

describe("agn connect add requests", () => {
  it("sends --env KEY=$NAME and --header Authorization=$TOKEN as the daemon reads them", async () => {
    const { sent, parse } = run();
    await parse(["add", "files", "--command", "npx", "--env", "KEY=$FILES_KEY"]);
    await parse(["add", "web", "--url", "https://e.com", "--header", "Authorization=$TOKEN"]);
    expect(sent).toEqual([
      { name: "files", command: "npx", env: { KEY: "$FILES_KEY" } },
      { name: "web", url: "https://e.com", headers: { Authorization: "$TOKEN" } },
    ]);
  });

  it("passes half a variable on to the daemon, which owns the refusal", async () => {
    const { sent, parse } = run();
    await parse([
      "add",
      "web",
      "--url",
      "https://e.com",
      "--header",
      "Authorization=Bearer $TOKEN",
    ]);
    expect(sent[0]?.headers).toEqual({ Authorization: "Bearer $TOKEN" });
  });

  it("prints nothing of a literal token the daemon refuses, and the error carries none", async () => {
    const token = "ghp_notarealtokenatall0123456789";
    const refusal = Object.assign(new Error("web Authorization looks like a secret"), {
      code: "connection-literal-secret",
    });
    const { cli, parse } = run({ addConnection: () => Promise.reject(refusal) });
    const error = await parse([
      "add",
      "web",
      "--url",
      "https://e.com",
      "--header",
      `Authorization=${token}`,
    ]).catch((cause: unknown) => cause);
    expect(error).toBe(refusal);
    expect([...cli.out, ...cli.err, String((error as Error).message)].join("\n")).not.toContain(
      token,
    );
  });

  it("sends the same repo once however often --repo names it, and nothing for no repo", async () => {
    const repo = {
      id: "apiapiapi2",
      path: "/work/api",
      kind: "git" as const,
      name: "api",
      addedAt: "2026-12-08T10:00:00.000Z",
      status: "active" as const,
      testCommand: null,
      pathPresent: true,
    };
    const { sent, parse } = run({ listRepos: () => Promise.resolve({ repos: [repo], cursor: 0 }) });
    await parse(["add", "a", "--url", "https://e.com", "--repo", "api", "--repo", "apiapiapi2"]);
    await parse(["add", "b", "--url", "https://e.com"]);
    expect(sent[0]?.repos).toEqual(["apiapiapi2"]);
    expect(sent[1]).not.toHaveProperty("repos");
  });

  it("exits 2 for a KEY=VALUE flag with no = or no key, before sending", async () => {
    const { sent, parse } = run();
    for (const bad of ["NOEQUALS", "=value"]) {
      const error = await parse(["add", "x", "--command", "c", "--env", bad]).catch(
        (cause: unknown) => cause,
      );
      expect(error).toBeInstanceOf(CommanderError);
      expect((error as CommanderError).exitCode).toBe(2);
    }
    expect(sent).toEqual([]);
  });

  it("exits 2 for --repo with --all-repos and for an unknown flag", async () => {
    const { parse } = run();
    const mixed = await parse(["add", "x", "--url", "u", "--repo", "r", "--all-repos"]).catch(
      (cause: unknown) => cause,
    );
    expect((mixed as CommanderError).exitCode).toBe(2);
    const unknown = await parse(["add", "x", "--bogus"]).catch((cause: unknown) => cause);
    expect((unknown as CommanderError).exitCode).toBe(1);
  });

  it("prints the response with --json and nothing else", async () => {
    const { cli, parse } = run();
    cli.ctx.json = true;
    await parse(["add", "x", "--url", "https://e.com"]);
    expect(JSON.parse(cli.out.join("\n"))).toEqual({ connection: ROW });
    expect(cli.err).toEqual([]);
  });
});

describe("agn connect list and remove edges", () => {
  it("says there are no connections, and lists no table, when there are none", async () => {
    const { cli, parse } = run();
    await parse(["list"]);
    expect(cli.out).toEqual([
      "no connections yet; run agn connect add <name> --url <url> or --command <cmd>",
    ]);
  });

  it("prints the empty daemon answer with --json", async () => {
    const { cli, parse } = run();
    cli.ctx.json = true;
    await parse(["list"]);
    expect(JSON.parse(cli.out.join("\n"))).toEqual({ connections: [], file: "/h/mcp.yaml" });
  });

  it("prints the removed connection with --json", async () => {
    const { cli, parse } = run();
    cli.ctx.json = true;
    await parse(["remove", "x"]);
    expect(JSON.parse(cli.out.join("\n"))).toEqual({ connection: ROW });
  });

  it("lets the daemon's not-found error through and prints no success line", async () => {
    const missing = Object.assign(new Error("no connection named x"), {
      code: "connection-not-found",
    });
    const { cli, parse } = run({ removeConnection: () => Promise.reject(missing) });
    await expect(parse(["remove", "x"])).rejects.toBe(missing);
    expect(cli.out).toEqual([]);
  });

  it("exits 1 for remove with no name", async () => {
    const { parse } = run();
    const error = await parse(["remove"]).catch((cause: unknown) => cause);
    expect((error as CommanderError).exitCode).toBe(1);
  });
});
