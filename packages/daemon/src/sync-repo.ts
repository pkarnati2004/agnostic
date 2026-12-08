import { homedir } from "node:os";
import {
  CoreError,
  errorMessage,
  type Repo,
  readAgText,
  readMcpConfig,
  readWorkflows,
  type SyncRequest,
  type SyncResponse,
  type SyncWrite,
} from "@agnostic/core";
import { mcpTargets, workflowTargets } from "@agnostic/registry";
import {
  applySyncPlan,
  type McpSyncPlan,
  planMcpSync,
  planSync,
  planWorkflowSync,
  readMcpExisting,
  readSyncInputs,
  readWorkflowExisting,
  writeTextFile,
} from "@agnostic/sync";
import type { DaemonContext } from "./app.js";
import { resolveWorkflowRoles } from "./workflow-roles.js";

/**
 * Everything one sync writes into `dir`: the two instruction files, the servers of `.ag/mcp.yaml`,
 * and every workflow under `dir`'s own `.ag/workflows/` compiled into the agents and commands of
 * each harness whose registry row names a layout. All or nothing across the lists, so one file
 * written by hand leaves the whole set as it was. A target whose file is per user sits outside the
 * repo, and those are written last.
 */
export async function syncRepo(
  ctx: DaemonContext,
  repo: Repo,
  dir: string,
  req: SyncRequest,
): Promise<SyncResponse> {
  const opts = { force: req.force === true };
  const config = await readMcpConfig(dir);
  const workflows = await readWorkflows(dir);
  const instructions = await planInstructions(dir, config !== null || workflows.length > 0, opts);
  const home = ctx.env.HOME ?? homedir();
  const targets = mcpTargets();
  const mcpExisting = await readMcpExisting(targets, dir, home);
  // Thrown here, before anything is written: a duplicate Codex table, or a target agn cannot read.
  const mcp = planMcpSync({ config, repoId: repo.id, targets, existing: mcpExisting });
  const layouts = workflowTargets();
  const { resolved, roles } = await resolveWorkflowRoles(ctx, repo, workflows, layouts);
  const existing = await readWorkflowExisting(dir, resolved, layouts);
  const workflowWrites = planWorkflowSync(
    { workflows: resolved, targets: layouts, existing },
    opts,
  );
  const writes = [...instructions, ...mcp.writes, ...workflowWrites];
  if (req.dryRun === true) {
    return { writes, mcp: mcp.rows, roles, applied: false };
  }
  await applySyncPlan(dir, writes);
  await writeUserMcpFiles(repo, mcp);
  return { writes, mcp: mcp.rows, roles, applied: true };
}

/** A per-user MCP config is outside the repo, so agn says out loud what it wrote. */
async function writeUserMcpFiles(repo: Repo, mcp: McpSyncPlan): Promise<void> {
  for (const write of mcp.userWrites) {
    await writeTextFile(write.file, write.text);
    process.stderr.write(`agn wrote its MCP servers for ${repo.name} to ${write.file}\n`);
  }
}

/**
 * A repo can carry `mcp.yaml` or workflows and no `instructions.md`; each part of `.ag/` generates
 * on its own. With none of them, `readSyncInputs` says there is nothing to generate from.
 */
async function planInstructions(
  dir: string,
  hasOtherSource: boolean,
  opts: { force: boolean },
): Promise<SyncWrite[]> {
  if (hasOtherSource && (await readAgText(dir, "instructions.md")) === null) {
    return [];
  }
  return planSync(await readSyncInputs(dir), opts);
}

/**
 * What a launch calls for the directory the agent will run in. The source is that directory's own
 * committed `.ag/` (ADR 013: from the commit, never the main checkout's working tree), so a
 * worktree cut from a base older than the last sync still gets the current text and the current
 * roles. A repo without `.ag/` syncs nothing, and a file someone wrote by hand costs a line in the
 * log rather than the whole run.
 */
export async function ensureSynced(ctx: DaemonContext, repo: Repo, cwd: string): Promise<void> {
  try {
    if (!(await hasSyncSource(cwd))) {
      return;
    }
    await syncRepo(ctx, repo, cwd, {});
  } catch (cause) {
    ctx.log.warn("sync skipped", {
      cwd,
      code: cause instanceof CoreError ? cause.code : "unknown",
      message: errorMessage(cause),
    });
  }
}

/** Any part of `.ag/` is reason enough to sync: the instructions, the MCP servers, the workflows. */
async function hasSyncSource(dir: string): Promise<boolean> {
  return (
    (await readAgText(dir, "instructions.md")) !== null ||
    (await readMcpConfig(dir)) !== null ||
    (await readWorkflows(dir)).length > 0
  );
}
