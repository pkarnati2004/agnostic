import type { Client, ClientLimits, HandoffTaskRequest, RunTaskRequest } from "@agnostic/core";
import type { Ledger } from "@agnostic/ledger";
import { type McpTool, tools } from "@agnostic/mcp";
import { DaemonError } from "./error.js";

/** Tools visible to this client in `tools/list` and dispatchable over `POST /mcp`. */
export function clientTools(limits: ClientLimits): McpTool<unknown>[] {
  return tools.filter((tool) => isToolAllowed(limits, tool));
}

function isToolAllowed(limits: ClientLimits, tool: McpTool<unknown>): boolean {
  if (tool.readOnly) {
    return true;
  }
  if (limits.readOnly) {
    return false;
  }
  if (tool.name === "agn_bot_run") {
    return limits.allowBotRun;
  }
  return true;
}

/**
 * Returns a `client-tool-denied` refusal when `name` is a real agn tool that this client's limits
 * disallow, or `null` when `name` is not a tool agn knows at all (which becomes JSON-RPC -32602).
 */
export function clientToolRefusal(client: Client, name: string): DaemonError | null {
  const tool = tools.find((candidate) => candidate.name === name);
  if (tool === undefined || isToolAllowed(client.limits, tool)) {
    return null;
  }
  if (name === "agn_bot_run" && !client.limits.readOnly) {
    return new DaemonError(`client ${client.name} may not run bots via ${name}`, {
      code: "client-tool-denied",
      hint: "Create the client with `agn mcp clients add <name> --allow-bot-run` to allow it.",
    });
  }
  return new DaemonError(`client ${client.name} is read-only and may not call ${name}`, {
    code: "client-tool-denied",
    hint: "Create a client without `--read-only` to allow write tools.",
  });
}

export function isRepoAllowed(limits: ClientLimits, repoId: string): boolean {
  return limits.repos === "all" || limits.repos.includes(repoId);
}

export function assertRepoAllowed(client: Client, repoId: string): void {
  if (isRepoAllowed(client.limits, repoId)) {
    return;
  }
  throw new DaemonError(`client ${client.name} may not access repo ${repoId}`, {
    code: "client-repo-denied",
    hint: "Add the repo with `agn mcp clients add <name> --repos ...` to allow it.",
  });
}

export function assertRunAllowed(
  ledger: Ledger,
  client: Client,
  repoId: string,
  req: RunTaskRequest,
): void {
  assertWriteAllowed(client, "agn_run");
  assertRepoAllowed(client, repoId);
  if (req.ignoreBudget === true && !client.limits.allowIgnoreBudget) {
    throw new DaemonError(`client ${client.name} may not pass ignoreBudget`, {
      code: "client-flag-denied",
      hint: "Create the client with `agn mcp clients add <name> --allow-ignore-budget`.",
    });
  }
  if (req.skipTests === true && !client.limits.allowSkipTests) {
    throw new DaemonError(`client ${client.name} may not pass skipTests`, {
      code: "client-flag-denied",
      hint: "Create the client with `agn mcp clients add <name> --allow-skip-tests`.",
    });
  }
  assertBelowMaxRunning(ledger, client);
}

export function assertHandoffAllowed(
  client: Client,
  repoId: string,
  req: HandoffTaskRequest,
): void {
  assertWriteAllowed(client, "agn_handoff");
  assertRepoAllowed(client, repoId);
  if (req.ignoreBudget === true && !client.limits.allowIgnoreBudget) {
    throw new DaemonError(`client ${client.name} may not pass ignoreBudget`, {
      code: "client-flag-denied",
      hint: "Create the client with `agn mcp clients add <name> --allow-ignore-budget`.",
    });
  }
}

export function assertBotRunAllowed(
  ledger: Ledger,
  client: Client,
  repoId: string | undefined,
): void {
  if (client.limits.readOnly || !client.limits.allowBotRun) {
    throw (
      clientToolRefusal(client, "agn_bot_run") ??
      new DaemonError("denied", { code: "client-tool-denied" })
    );
  }
  if (repoId !== undefined) {
    assertRepoAllowed(client, repoId);
  }
  assertBelowMaxRunning(ledger, client);
}

export function assertWriteAllowed(client: Client, toolName: string): void {
  if (client.limits.readOnly) {
    throw (
      clientToolRefusal(client, toolName) ??
      new DaemonError(`client ${client.name} is read-only`, { code: "client-tool-denied" })
    );
  }
}

function assertBelowMaxRunning(ledger: Ledger, client: Client): void {
  const open = ledger.tasks.countOpen(client.name);
  if (open >= client.limits.maxRunning) {
    throw new DaemonError(
      `client ${client.name} already has ${open} open task(s) (limit: ${client.limits.maxRunning})`,
      {
        code: "client-max-running",
        hint: "Wait for an open task to finish or raise `--max-running` when creating the client.",
      },
    );
  }
}
