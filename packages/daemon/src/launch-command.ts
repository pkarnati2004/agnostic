import {
  COMMIT_PROMPT_FILE,
  type Connection,
  commitPrompt,
  composeLaunchPrompt,
  connectionsFor,
  type LaunchCommand,
  type LaunchPromptInput,
  type Profile,
  type Repo,
  type RepoStateInput,
  readAgText,
  readConnections,
  readMcpConfig,
  readTaskNote,
  referencedSecrets,
  type Task,
  type TaskNoteHandoff,
} from "@agnostic/core";
import { AGN_TASK_ID } from "@agnostic/hooks";
import { harnessDefinition, launchSpec, RegistryError, resumeSpec } from "@agnostic/registry";
import type { DaemonContext } from "./app.js";
import { botPromptInput } from "./bot-prompt.js";
import { readBot } from "./bots.js";
import { initialTaskNote } from "./initial-task-note.js";
import { splitLaunchEnv } from "./launch-secrets.js";
import { mcpRunConfig } from "./mcp-run-config.js";
import { memoryPromptInput } from "./memory-prompt.js";
import { providerEnv } from "./provider-env.js";

const OPEN: Task["status"][] = ["queued", "running", "waiting"];
const DONE_SHOWN = 5;

// A harness that cannot take a session id back, on this route or at all, starts fresh instead.
const FALLS_BACK_TO_FRESH = new Set(["resume-unsupported", "session-id-invalid"]);

/** One more section on the end of the composed prompt: a turn the caller is opening with. */
export type ExtraSection = { heading: string; body: string };

/** A first start, or a resume with no session id: the whole task context in one prompt. */
export async function freshLaunchCommand(
  ctx: DaemonContext,
  repo: Repo,
  task: Task,
  profile: Profile,
  extra: ExtraSection | null = null,
): Promise<LaunchCommand> {
  const context = await launchPrompt(ctx, repo, task);
  const prompt = extra === null ? context : `${context}\n## ${extra.heading}\n\n${extra.body}\n`;
  // A profile on the local route is launched against whichever server detection found serving it.
  const [{ servers }, effectiveEnv] = await Promise.all([
    ctx.detection.current(),
    providerEnv(ctx.env, await ctx.secretStore()),
  ]);
  const spec = launchSpec(profile, {
    prompt,
    env: effectiveEnv,
    servers,
    worktreePath: agnWorktree(task),
  });
  return await finalizeLaunch(ctx, repo, task, profile, spec);
}

/**
 * ADR 008: a harness that records its own session id can be handed it back, and the conversation
 * returns with nothing re-prompted. Null means this task has no such route, so the caller composes
 * the context prompt instead.
 */
export async function resumeLaunchCommand(
  ctx: DaemonContext,
  repo: Repo,
  task: Task,
  profile: Profile,
): Promise<LaunchCommand | null> {
  const sessionId = task.session?.sessionId ?? null;
  if (sessionId === null) {
    return null;
  }
  const effectiveEnv = await providerEnv(ctx.env, await ctx.secretStore());
  try {
    const spec = resumeSpec(profile, sessionId, effectiveEnv, agnWorktree(task));
    return await finalizeLaunch(ctx, repo, task, profile, { ...spec, promptAfterStart: null });
  } catch (cause) {
    if (cause instanceof RegistryError && FALLS_BACK_TO_FRESH.has(cause.code)) {
      return null;
    }
    throw cause;
  }
}

async function finalizeLaunch(
  ctx: DaemonContext,
  repo: Repo,
  task: Task,
  profile: Profile,
  spec: {
    command: string;
    args: string[];
    env: Record<string, string>;
    promptAfterStart: string | null;
  },
): Promise<LaunchCommand> {
  const allowed = await runConnections(ctx, repo, task);
  const mcpRun = await mcpRunConfig(ctx, task.id, profile, allowed);
  const names = await runSecretNames(repo, profile, allowed);
  const { env, secretEnv } = await splitLaunchEnv(
    ctx,
    { ...ctx.env, [AGN_TASK_ID]: task.id },
    { ...spec.env, ...mcpRun.env },
    names,
  );
  return {
    command: spec.command,
    args: [...spec.args, ...mcpRun.args],
    env,
    secretEnv,
    promptAfterStart: spec.promptAfterStart,
  };
}

/** Machine-level connections this run may use: repo connections plus the bot's named connections. */
export async function runConnections(
  ctx: DaemonContext,
  repo: Repo,
  task: Task,
  botConnections?: string[],
): Promise<Connection[]> {
  const all = await readConnections(ctx.paths.mcp);
  if (all.length === 0) {
    return [];
  }
  const names =
    botConnections ??
    (task.origin === "bot" && task.bot !== null ? await botConnectionNames(ctx, task.bot) : []);
  return connectionsFor(all, { repoId: repo.kind === "home" ? null : repo.id, names });
}

async function botConnectionNames(ctx: DaemonContext, name: string): Promise<string[]> {
  try {
    return (await readBot(ctx, name)).connections;
  } catch {
    return [];
  }
}

/** `$NAME` references from `.ag/mcp.yaml` and allowed per-run connections for this harness. */
export async function runSecretNames(
  repo: Repo,
  profile: Profile,
  allowed: Connection[],
): Promise<string[]> {
  const def = harnessDefinition(profile.harness);
  const repoServers =
    repo.kind === "home" || def.mcp === null
      ? []
      : ((await readMcpConfig(repo.path).catch(() => null))?.servers ?? []);
  const runServers = def.mcpRun === null ? [] : allowed;
  return referencedSecrets([...repoServers, ...runServers]);
}

/**
 * The worktree agn made for this task, or null. A folder task works in the checkout and an adopted
 * task sits in the user's own, so neither has one, and neither gets Codex's trust override.
 */
function agnWorktree(task: Task): string | null {
  return task.branch === null ? null : task.worktreePath;
}

/**
 * What the repo was doing, for a launch prompt or for a spec call. The task being launched is
 * excluded from the in-flight list; a spec is written before any task exists, so it excludes none.
 */
export async function repoStateInput(
  ctx: DaemonContext,
  repo: Repo,
  excludeTaskId: string | null,
): Promise<RepoStateInput> {
  const done = ctx.ledger.tasks.list({ repoId: repo.id, status: "done", limit: DONE_SHOWN });
  return {
    done: done.map((row) => ({ task: row, outcome: ctx.ledger.outcomes.get(row.id) })),
    inFlight: ctx.ledger.tasks
      .list({ repoId: repo.id, status: OPEN })
      .filter((row) => row.id !== excludeTaskId),
    decisions: await readAgText(repo.path, "decisions.md"),
  };
}

/** The whole task context a first start reads, in tmux or as an unattended bot run. */
export async function launchPrompt(ctx: DaemonContext, repo: Repo, task: Task): Promise<string> {
  return composeLaunchPrompt(await promptInput(ctx, repo, task));
}

/**
 * The spec comes from the note on disk, so a task the human edited is launched with what they
 * wrote; a note deleted since the run falls back to the prompt the task was created with.
 */
async function promptInput(ctx: DaemonContext, repo: Repo, task: Task): Promise<LaunchPromptInput> {
  return {
    task,
    note: (await readTaskNote(repo.path, task.id)) ?? initialTaskNote(task, task.prompt),
    ...(await repoStateInput(ctx, repo, task.id)),
    handoff: await parentHandoff(repo, task),
    commit: await commitSection(repo, task),
    memory: await memoryPromptInput(ctx, repo),
    bot: await botPromptInput(ctx, task),
  };
}

/**
 * The last thing a fresh prompt asks for, and only for a task working on a branch in a worktree of
 * agn's: a folder task has no branch of agn's, and an adopted one sits on the user's own. The file
 * is read at launch, so an edit to it takes effect on the next one.
 */
async function commitSection(repo: Repo, task: Task): Promise<string | null> {
  if (task.branch === null || task.worktreePath === null) {
    return null;
  }
  return commitPrompt({
    branch: task.branch,
    file: await readAgText(repo.path, COMMIT_PROMPT_FILE),
    // A fresh worktree has nothing uncommitted yet, so the launch asks for the task's own work.
    paths: [],
  });
}

/**
 * The section the handoff that created this task wrote into the parent's note, matched by the
 * timestamp the two share. A task resumed fresh months later reads the same section again, and a
 * note whose sections were edited by hand falls back to the last one.
 */
async function parentHandoff(repo: Repo, task: Task): Promise<TaskNoteHandoff | null> {
  const parentId = task.parentTaskId;
  if (parentId === undefined) {
    return null;
  }
  const note = await readTaskNote(repo.path, parentId);
  if (note === null) {
    return null;
  }
  return (
    note.handoffs.find((handoff) => handoff.at === task.createdAt) ?? note.handoffs.at(-1) ?? null
  );
}
