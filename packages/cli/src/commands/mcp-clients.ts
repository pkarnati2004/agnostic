import type { Client, RepoListRow } from "@agnostic/core";
import { Command } from "commander";
import { type CliContext, writeJson } from "../context.js";
import { resolveRepo } from "../resolve-repo.js";
import { type Column, renderTable } from "../table.js";

type AddFlags = {
  readOnly?: boolean;
  repos?: string;
  maxRunning?: string;
  allowIgnoreBudget?: boolean;
  allowSkipTests?: boolean;
  allowBotRun?: boolean;
};

export function mcpClientsCommand(ctx: CliContext): Command {
  return new Command("clients")
    .description("issue, list or revoke bearer tokens for remote MCP clients on POST /mcp")
    .addCommand(addCommand(ctx))
    .addCommand(listCommand(ctx))
    .addCommand(revokeCommand(ctx));
}

function addCommand(ctx: CliContext): Command {
  return new Command("add")
    .description("create a remote MCP client and print its bearer token once")
    .argument("<name>", "client name (letters, digits, hyphens, underscores)")
    .option("--read-only", "allow read tools only (no agn_run, agn_handoff, agn_stop, agn_resume)")
    .option("--repos <list>", "comma-separated repo ids, prefixes, names or paths")
    .option("--max-running <n>", "maximum concurrent open tasks this client may have (default 2)")
    .option("--allow-ignore-budget", "allow this client to pass ignoreBudget")
    .option("--allow-skip-tests", "allow this client to pass skipTests")
    .option("--allow-bot-run", "allow this client to call agn_bot_run")
    .action(async (name: string, flags: AddFlags, command: Command) => {
      const limits = await buildLimits(ctx, command, flags);
      const client = await ctx.client();
      const response = await client.addClient({
        name,
        ...(Object.keys(limits).length === 0 ? {} : { limits }),
      });
      if (ctx.json) {
        writeJson(ctx.io, response);
        return;
      }
      ctx.io.out(`client ${response.client.name} added`);
      ctx.io.out(response.token);
      ctx.io.err("Shown once; store it in the client's settings.");
    });
}

function listCommand(ctx: CliContext): Command {
  return new Command("list")
    .description("list remote MCP clients, their limits and state")
    .action(async () => {
      const client = await ctx.client();
      const response = await client.listClients();
      if (ctx.json) {
        writeJson(ctx.io, response);
        return;
      }
      if (response.clients.length === 0) {
        ctx.io.out("no clients yet; run agn mcp clients add <name>");
        return;
      }
      const { repos } = await client.listRepos({ all: true });
      for (const line of renderTable(response.clients, columns(repos))) {
        ctx.io.out(line);
      }
    });
}

function revokeCommand(ctx: CliContext): Command {
  return new Command("revoke")
    .description("revoke an active remote MCP client token")
    .argument("<name>", "client name")
    .action(async (name: string) => {
      const response = await (await ctx.client()).revokeClient(name);
      if (ctx.json) {
        writeJson(ctx.io, response);
        return;
      }
      ctx.io.out(
        `revoked ${response.client.name}; its next call is refused; running tasks keep running`,
      );
    });
}

async function buildLimits(ctx: CliContext, command: Command, flags: AddFlags) {
  const limits: Record<string, unknown> = {};
  if (flags.readOnly === true) {
    limits.readOnly = true;
  }
  if (flags.allowIgnoreBudget === true) {
    limits.allowIgnoreBudget = true;
  }
  if (flags.allowSkipTests === true) {
    limits.allowSkipTests = true;
  }
  if (flags.allowBotRun === true) {
    limits.allowBotRun = true;
  }
  if (flags.maxRunning !== undefined) {
    const parsed = Number(flags.maxRunning);
    if (!Number.isInteger(parsed) || parsed < 0) {
      command.error("error: --max-running must be a non-negative integer", {
        exitCode: 2,
        code: "commander.invalidArgument",
      });
    }
    limits.maxRunning = parsed;
  }
  if (flags.repos !== undefined) {
    const refs = flags.repos
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const resolved = await Promise.all(
      refs.map(async (ref) => (await resolveRepo(ctx, ref)).repoId),
    );
    limits.repos = [...new Set(resolved)];
  }
  return limits;
}

function columns(repos: RepoListRow[]): Column<Client>[] {
  return [
    { header: "name", value: (row) => row.name },
    { header: "limits", value: (row) => formatLimits(row, repos) },
    { header: "last used", value: (row) => row.lastUsedAt ?? "-" },
    { header: "state", value: (row) => (row.revokedAt === null ? "active" : "revoked") },
  ];
}

function formatLimits(client: Client, repos: RepoListRow[]): string {
  const { limits } = client;
  const parts: string[] = [];
  if (limits.readOnly) {
    parts.push("read-only");
  }
  if (limits.repos !== "all") {
    const names = limits.repos.map((id) => repos.find((r) => r.id === id)?.name ?? id);
    parts.push(`repos: ${names.join(",") || "none"}`);
  }
  if (limits.maxRunning !== 2) {
    parts.push(`max ${limits.maxRunning}`);
  }
  if (limits.allowIgnoreBudget) {
    parts.push("budget");
  }
  if (limits.allowSkipTests) {
    parts.push("skip-tests");
  }
  if (limits.allowBotRun) {
    parts.push("bot-run");
  }
  return parts.length === 0 ? "all" : parts.join(", ");
}
