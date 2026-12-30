import type { McpBackend, McpClient } from "@agnostic/mcp";
import type { CliContext } from "../context.js";
import { resolveRepo, worktreeTaskId } from "../resolve-repo.js";

/** The tools' defaults come from the directory `agn mcp` was started in, as every command's do. */
export function cliBackend(ctx: CliContext): McpBackend {
  return {
    client: lazyClient(ctx),
    resolveRepo: async (flag) => (await resolveRepo(ctx, flag)).repoId,
    defaultTaskId: () => worktreeTaskId(ctx, undefined),
  };
}

/** The daemon starts on the first call that needs it, so a handshake alone never starts one. */
function lazyClient(ctx: CliContext): McpClient {
  const client = () => ctx.client();
  return {
    listRepos: async (query) => (await client()).listRepos(query),
    listTasks: async (repoId, query) => (await client()).listTasks(repoId, query),
    listAllTasks: async (query) => (await client()).listAllTasks(query),
    getTask: async (id) => (await client()).getTask(id),
    taskOutcome: async (id) => (await client()).taskOutcome(id),
    taskUsage: async (id) => (await client()).taskUsage(id),
    recommend: async (body) => (await client()).recommend(body),
    usage: async () => (await client()).usage(),
    profiles: async () => (await client()).profiles(),
    queue: async () => (await client()).queue(),
    runTask: async (repoId, body) => (await client()).runTask(repoId, body),
    runBot: async (name, body) => (await client()).runBot(name, body),
    handoffTask: async (id, body) => (await client()).handoffTask(id, body),
    stopTask: async (id) => (await client()).stopTask(id),
    resumeTask: async (id) => (await client()).resumeTask(id),
  };
}
