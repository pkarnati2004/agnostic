import { isAbsolute, resolve } from "node:path";
import type { Client, Repo, Task } from "@agnostic/core";
import type { McpBackend, McpClient } from "@agnostic/mcp";
import type { DaemonContext } from "./app.js";
import { startBotRun } from "./bot-start.js";
import {
  assertBotRunAllowed,
  assertHandoffAllowed,
  assertRepoAllowed,
  assertRunAllowed,
  assertWriteAllowed,
  isRepoAllowed,
} from "./client-limits.js";
import { DaemonError } from "./error.js";
import { handoffTask } from "./handoff-task.js";
import { assertNotHome } from "./home-repo.js";
import { queueRows } from "./queue.js";
import { resolveRepoId, resolveTaskId } from "./resolve-id.js";
import { resumeTask } from "./resume-task.js";
import { readTaskOutcome } from "./routes/outcomes.js";
import { computeRecommend } from "./routes/recommend.js";
import { readRepoList } from "./routes/repos.js";
import { listed } from "./routes/tasks.js";
import { readMachineUsage, readTaskUsage } from "./routes/usage.js";
import { startTask } from "./start-task.js";

/**
 * In-process MCP backend for a remote client authenticated on `POST /mcp`. Enforces the client's
 * repo scope, write flags, `maxRunning`, `readOnly`, and `allowBotRun` on every operation.
 */
export function clientBackend(ctx: DaemonContext, client: Client): McpBackend {
  const resolveRepo = async (flag: string | undefined): Promise<string> => {
    if (flag === undefined) {
      throw new DaemonError("`repo` is required for remote MCP calls", {
        code: "repo-required",
        hint: "Pass a repo id, id prefix, name or absolute path in the `repo` argument.",
      });
    }
    const repo = findRepo(ctx, flag);
    assertRepoAllowed(client, repo.id);
    return repo.id;
  };

  const resolveAllowedTask = async (id: string): Promise<Task> => {
    const task = await ctx.lifecycle.reconcile(resolveTaskId(ctx.ledger, id));
    if (!isTaskVisible(ctx, client, task)) {
      assertRepoAllowed(client, task.repoId);
    }
    return task;
  };

  const mcpClient: McpClient = {
    async listRepos(query) {
      const list = await readRepoList(ctx, query?.all === true);
      return {
        ...list,
        repos: list.repos.filter(
          (repo) => repo.kind !== "home" && isRepoAllowed(client.limits, repo.id),
        ),
      };
    },
    async listTasks(repoId, query) {
      const repo = resolveRepoId(ctx.ledger, repoId);
      assertRepoAllowed(client, repo.id);
      await ctx.lifecycle.reconcileAll();
      return await listed(ctx, statusQuery(query), repo.id);
    },
    async listAllTasks(query) {
      await ctx.lifecycle.reconcileAll();
      const list = await listed(ctx, statusQuery(query), null);
      return {
        ...list,
        tasks: list.tasks.filter((task) => isTaskVisible(ctx, client, task)),
      };
    },
    async getTask(id) {
      return { task: await resolveAllowedTask(id) };
    },
    async taskOutcome(id) {
      await resolveAllowedTask(id);
      return await readTaskOutcome(ctx, id);
    },
    async taskUsage(id) {
      await resolveAllowedTask(id);
      return await readTaskUsage(ctx, id);
    },
    async recommend(body) {
      const repo = resolveRepoId(ctx.ledger, body.repoId);
      assertRepoAllowed(client, repo.id);
      return await computeRecommend(ctx, { ...body, repoId: repo.id });
    },
    usage: () => readMachineUsage(ctx),
    async profiles() {
      const detection = await ctx.detection.current();
      return { profiles: detection.profiles, detectedAt: detection.detectedAt };
    },
    async queue() {
      const res = await queueRows(ctx);
      return {
        ...res,
        rows: res.rows.filter((row) => isTaskVisible(ctx, client, row.task)),
      };
    },
    async runTask(repoId, body) {
      const repo = resolveRepoId(ctx.ledger, repoId);
      assertNotHome(repo, "start a task");
      assertRunAllowed(ctx.ledger, client, repo.id, body);
      return { task: await startTask(ctx, repo, body, { startedBy: client.name }) };
    },
    async runBot(name, body) {
      const repoId = body.repo === undefined ? undefined : resolveRepoId(ctx.ledger, body.repo).id;
      assertBotRunAllowed(ctx.ledger, client, repoId);
      return await startBotRun(
        ctx,
        name,
        { ...body, ...(repoId === undefined ? {} : { repo: repoId }) },
        { exclusive: false, startedBy: client.name },
      );
    },
    async handoffTask(id, body) {
      const parent = await resolveAllowedTask(id);
      assertHandoffAllowed(client, parent.repoId, body);
      return await handoffTask(ctx, parent, body, { startedBy: client.name });
    },
    async stopTask(id) {
      assertWriteAllowed(client, "agn_stop");
      const task = await resolveAllowedTask(id);
      return { task: await ctx.lifecycle.stop(task) };
    },
    async resumeTask(id) {
      assertWriteAllowed(client, "agn_resume");
      const task = await resolveAllowedTask(id);
      return await resumeTask(ctx, task);
    },
  };

  return {
    client: mcpClient,
    resolveRepo,
    defaultTaskId: () => Promise.resolve(null),
  };
}

function findRepo(ctx: DaemonContext, ref: string): Repo {
  if (isAbsolute(ref)) {
    const abs = resolve(ref);
    const byPath = ctx.ledger.repos.list().find((repo) => repo.path === abs);
    if (byPath !== undefined) {
      return byPath;
    }
  }
  const byName = ctx.ledger.repos
    .list({ status: ["active", "archived"] })
    .filter((repo) => repo.kind !== "home" && repo.name === ref);
  if (byName.length === 1 && byName[0] !== undefined) {
    return byName[0];
  }
  return resolveRepoId(ctx.ledger, ref);
}

function isTaskVisible(
  ctx: DaemonContext,
  client: Client,
  task: Pick<Task, "repoId" | "startedBy">,
): boolean {
  if (isRepoAllowed(client.limits, task.repoId)) {
    return true;
  }
  // A home-repo bot run started by this client remains readable by it even when `repos` is scoped.
  const repo = ctx.ledger.repos.get(task.repoId);
  return repo?.kind === "home" && task.startedBy === client.name;
}

function statusQuery(query?: { status?: readonly string[] }): Record<string, string> {
  return query?.status === undefined ? {} : { status: query.status.join(",") };
}
