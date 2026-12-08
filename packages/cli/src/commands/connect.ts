import type { AddConnectionRequest, ConnectionRow, RepoListRow } from "@agnostic/core";
import { Command } from "commander";
import { type CliContext, writeJson } from "../context.js";
import { repoByRef } from "../resolve-repo.js";
import { type Column, renderTable } from "../table.js";

type AddFlags = {
  url?: string;
  header: string[];
  command?: string;
  arg: string[];
  env: string[];
  repo: string[];
  allRepos?: boolean;
};

export function connectCommand(ctx: CliContext): Command {
  return new Command("connect")
    .description("add, list or remove the MCP servers agents on this machine may use")
    .addCommand(addCommand(ctx))
    .addCommand(listCommand(ctx))
    .addCommand(removeCommand(ctx));
}

function addCommand(ctx: CliContext): Command {
  return new Command("add")
    .description("add an MCP server: a --url to reach or a --command to run")
    .argument("<name>", "the server's name in each agent's config")
    .option("--url <url>", "the address of a remote server")
    .option("--header <key=value>", "a header for a remote server; repeatable", collect, [])
    .option("--command <command>", "the program of a local server")
    .option("--arg <arg>", "an argument to the command; repeatable", collect, [])
    .option("--env <key=value>", "a variable for the command; repeatable", collect, [])
    .option("--repo <repo>", "a repo id, name or path whose tasks get it; repeatable", collect, [])
    .option("--all-repos", "every repo's tasks get it")
    .action(async (name: string, flags: AddFlags, command: Command) => {
      if (flags.allRepos === true && flags.repo.length > 0) {
        command.error("error: pass --repo or --all-repos, not both", {
          exitCode: 2,
          code: "commander.conflictingOption",
        });
      }
      const client = await ctx.client();
      const { repos } = await client.listRepos({ all: true });
      const request = await addRequest(ctx, command, name, flags, repos);
      const response = await client.addConnection(request);
      if (ctx.json) {
        writeJson(ctx.io, response);
        return;
      }
      const { connection } = response;
      ctx.io.out(
        `added ${connection.name} (${connection.kind}, repos: ${repoNames(connection, repos, "none")})`,
      );
      for (const secret of connection.secrets) {
        ctx.io.out(
          secret.set
            ? `secret ${secret.name}: set`
            : `secret ${secret.name}: not set; run agn secret set ${secret.name}`,
        );
      }
    });
}

async function addRequest(
  ctx: CliContext,
  command: Command,
  name: string,
  flags: AddFlags,
  repos: RepoListRow[],
): Promise<AddConnectionRequest> {
  const chosen = await Promise.all(flags.repo.map((ref) => repoByRef(ctx, ref, repos)));
  const headers = pairs(command, "--header", flags.header);
  const env = pairs(command, "--env", flags.env);
  // Only what the user passed is sent, so the daemon's schema names a wrong mix of flags itself.
  return {
    name,
    ...(flags.url === undefined ? {} : { url: flags.url }),
    ...(flags.header.length === 0 ? {} : { headers }),
    ...(flags.command === undefined ? {} : { command: flags.command }),
    ...(flags.arg.length === 0 ? {} : { args: flags.arg }),
    ...(flags.env.length === 0 ? {} : { env }),
    ...(flags.allRepos === true
      ? { repos: "all" as const }
      : chosen.length === 0
        ? {}
        : { repos: [...new Set(chosen.map((repo) => repo.id))] }),
  };
}

const COLUMNS = (repos: RepoListRow[]): Column<ConnectionRow>[] => [
  { header: "name", value: (row) => row.name },
  { header: "kind", value: (row) => row.kind },
  { header: "target", value: target },
  { header: "repos", value: (row) => repoNames(row, repos, "-") },
  {
    header: "secrets",
    value: (row) =>
      row.secrets.length === 0
        ? "-"
        : row.secrets.map((s) => `${s.name} ${s.set ? "set" : "missing"}`).join(", "),
  },
];

function listCommand(ctx: CliContext): Command {
  return new Command("list")
    .description("list the MCP servers added with agn connect add")
    .action(async () => {
      const client = await ctx.client();
      const response = await client.listConnections();
      if (ctx.json) {
        writeJson(ctx.io, response);
        return;
      }
      if (response.connections.length === 0) {
        ctx.io.out("no connections yet; run agn connect add <name> --url <url> or --command <cmd>");
        return;
      }
      const { repos } = await client.listRepos({ all: true });
      for (const line of renderTable(response.connections, COLUMNS(repos))) {
        ctx.io.out(line);
      }
    });
}

function removeCommand(ctx: CliContext): Command {
  return new Command("remove")
    .description("remove an MCP server added with agn connect add")
    .argument("<name>", "the server's name")
    .action(async (name: string) => {
      const response = await (await ctx.client()).removeConnection(name);
      if (ctx.json) {
        writeJson(ctx.io, response);
        return;
      }
      ctx.io.out(`removed ${response.connection.name}`);
    });
}

function target(row: ConnectionRow): string {
  return row.kind === "remote" ? row.url : [row.command, ...row.args].join(" ");
}

/** Names where the repo is known; a repo removed since keeps its id, which is all there is. */
function repoNames(row: ConnectionRow, repos: RepoListRow[], none: string): string {
  if (row.repos === "all") {
    return "all";
  }
  if (row.repos.length === 0) {
    return none;
  }
  return row.repos.map((id) => repos.find((repo) => repo.id === id)?.name ?? id).join(", ");
}

/** `KEY=VALUE`, split at the first `=`, so a value may hold one; a bad one is never echoed. */
function pairs(command: Command, flag: string, values: string[]): Record<string, string> {
  const entries = values.map((value): [string, string] => {
    const at = value.indexOf("=");
    if (at <= 0) {
      return command.error(`error: ${flag} takes KEY=VALUE`, {
        exitCode: 2,
        code: "commander.invalidArgument",
      });
    }
    return [value.slice(0, at), value.slice(at + 1)];
  });
  return Object.fromEntries(entries);
}

/** commander hands each repeated flag to the same option, so they collect rather than overwrite. */
function collect(value: string, previous: string[]): string[] {
  return [...previous, value];
}
