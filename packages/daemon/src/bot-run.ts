import {
  type BotDefinition,
  errorMessage,
  isClosed,
  type PermissionMode,
  type Prepared,
  ProcessError,
  type Repo,
  type RunRecord,
  run,
  type Task,
  type TaskStatus,
} from "@agnostic/core";
import { AGN_TASK_ID } from "@agnostic/hooks";
import { type HeadlessRunSpec, headlessRunSpec } from "@agnostic/registry";
import type { DaemonContext } from "./app.js";
import { launchPrompt, runConnections, runSecretNames } from "./launch-command.js";
import { splitLaunchEnv } from "./launch-secrets.js";
import { mcpRunConfig } from "./mcp-run-config.js";
import { providerEnv } from "./provider-env.js";
import { writeRunFiles } from "./run-files.js";
import { type LaunchOptions, prepareRun } from "./start-task.js";
import { syncTaskNote } from "./task-note-sync.js";

/** A fixed ceiling on one unattended run; `DaemonDeps.botRunTimeoutMs` shortens it for tests. */
const BOT_RUN_TIMEOUT_MS = 30 * 60_000;

export type UnattendedOptions = { launch: LaunchOptions; bot: BotDefinition; mode: PermissionMode };

/** How the process ended: its stdout, and its exit code or why it has none. */
type Exit = { stdout: string; exitCode: number | null; end: "exit" | "timeout" | "signal" };

/** What the run leaves: the status it ends in, `run.json`'s fields, and `result.md`'s text. */
type Ending = Pick<RunRecord, "needed" | "failure" | "exitCode" | "sessionId"> & {
  status: TaskStatus;
  result: string | null;
};

/**
 * One run of the harness's own one-shot form, with no tmux and nobody attached (pick 3). The task
 * is running with the process's pid once this returns; the exit is recorded in the background,
 * where `result.md` and `run.json` are written before the final status, so a reader that sees the
 * status finds both files.
 */
export async function runUnattended(
  ctx: DaemonContext,
  repo: Repo,
  task: Task,
  opts: UnattendedOptions,
): Promise<Task> {
  try {
    const started = await start(ctx, repo, task, opts);
    ctx.lifecycle.track(task.id, started.done);
    return started.task;
  } catch (cause) {
    await syncTaskNote(repo.path, ctx.ledger.tasks.setStatus(task.id, "failed"), ctx.log);
    throw cause;
  }
}

async function start(
  ctx: DaemonContext,
  repo: Repo,
  task: Task,
  opts: UnattendedOptions,
): Promise<{ task: Task; done: Promise<void> }> {
  const prepared = await prepareRun(ctx, repo, task, opts.launch);
  const effectiveEnv = await providerEnv(ctx.env, await ctx.secretStore());
  const spec = headlessRunSpec(opts.launch.profile, {
    prompt: await launchPrompt(ctx, repo, { ...task, branch: prepared.branch }),
    env: effectiveEnv,
    permissionMode: opts.mode,
    worktreePath: prepared.branch === null ? null : task.worktreePath,
  });
  const allowed = await runConnections(ctx, repo, task, opts.bot.connections);
  const mcpRun = await mcpRunConfig(ctx, task.id, opts.launch.profile, allowed);
  const names = await runSecretNames(repo, opts.launch.profile, allowed);
  const { env, secretEnv } = await splitLaunchEnv(
    ctx,
    { ...ctx.env, [AGN_TASK_ID]: task.id },
    { ...spec.env, ...mcpRun.env },
    names,
  );
  const record = runRecord(task, opts.bot);
  await writeRunFiles(ctx.paths, task.id, record, null);
  const spawned: { task: Task | null } = { task: null };
  // Unattended runs spawn directly via execve (no tmux client argv), so env + secretEnv pass via OS env.
  const exit = run(await binary(ctx, opts, spec), [...spec.args, ...mcpRun.args], {
    cwd: prepared.cwd,
    env: { ...env, ...secretEnv },
    input: spec.input,
    timeoutMs: ctx.botRunTimeoutMs ?? BOT_RUN_TIMEOUT_MS,
    // The harness's exit, the timeout and `agn stop` then end its shell commands and servers too.
    ownGroup: true,
    onSpawn: (pid) => {
      spawned.task = ctx.ledger.tasks.start(task.id, startedRow(opts, prepared, pid));
    },
  }).then(exited, failedExit);
  if (spawned.task === null) {
    // The binary did not start, so there is no pid and nothing to wait for.
    const ended = await exit;
    const failed: RunRecord = { ...record, status: "failed", failure: "exit", endedAt: now() };
    await writeRunFiles(ctx.paths, task.id, failed, null);
    throw ended.cause;
  }
  const done = exit
    .then((ended) => finishRun(ctx, task, record, spec, ended))
    .catch((cause: unknown) => notRecorded(ctx, task, cause));
  return { task: spawned.task, done };
}

/** The path detection found, as the spec writer runs it; the bare binary when it found none. */
async function binary(
  ctx: DaemonContext,
  opts: UnattendedOptions,
  spec: HeadlessRunSpec,
): Promise<string> {
  const { harnesses } = await ctx.detection.current();
  const row = harnesses.find((report) => report.harness === opts.launch.profile.harness);
  return row?.path ?? spec.command;
}

function startedRow(opts: UnattendedOptions, prepared: Prepared, pid: number) {
  return {
    branch: prepared.branch,
    baseCommit: prepared.baseCommit,
    // No tmux handle: the pid is what `agn stop` ends and what a daemon restart reconciles.
    session: {
      harness: opts.launch.profile.harness,
      sessionId: null,
      tmuxSession: null,
      tmuxSocket: null,
      launchId: null,
      pid,
      cwd: prepared.cwd,
      lastSeenAt: new Date().toISOString(),
    },
  };
}

function exited(result: { stdout: string; exitCode: number }): Exit & { cause: null } {
  return { stdout: result.stdout, exitCode: result.exitCode, end: "exit", cause: null };
}

function failedExit(cause: unknown): Exit & { cause: unknown } {
  if (!(cause instanceof ProcessError)) {
    return { stdout: "", exitCode: null, end: "exit", cause };
  }
  const end =
    cause.code === "process-timeout" ? "timeout" : cause.exitCode === null ? "signal" : "exit";
  // A killed process has no exit code of its own, whatever the shell reported for it.
  const exitCode = end === "exit" ? cause.exitCode : null;
  return { stdout: cause.stdout, exitCode, end, cause };
}

async function finishRun(
  ctx: DaemonContext,
  task: Task,
  record: RunRecord,
  spec: HeadlessRunSpec,
  exit: Exit,
): Promise<void> {
  const ending = endingOf(exit, spec, ctx, task.id);
  const current = ctx.ledger.tasks.get(task.id) ?? task;
  // `agn stop` closed it while it ran: that status stands, and the record says so. A stop that
  // lands after this read is still safe: `settle` in `finish` refuses to move a closed task.
  const stopped = isClosed(current.status);
  const status = stopped ? current.status : ending.status;
  const sessionId = ending.sessionId ?? current.session?.sessionId ?? null;
  const ended: RunRecord = {
    ...record,
    status: recordStatus(status),
    needed: ending.needed,
    // A harness that traps TERM exits non-zero; the stop, not the exit, ended the run.
    failure: stopped ? null : ending.failure,
    exitCode: ending.exitCode,
    sessionId,
    endedAt: now(),
  };
  await writeRunFiles(ctx.paths, task.id, ended, ending.result);
  if (current.session) {
    // The process is gone: no pid for reconcile to read, and the id a resume hands back.
    ctx.ledger.tasks.setSession(task.id, { ...current.session, pid: null, sessionId });
  }
  await ctx.lifecycle.finish(current, status);
}

/**
 * A disk that refused `run.json` must not leave the row running until reconcile calls it stopped:
 * the task ends failed, with no record of why beyond the log.
 */
async function notRecorded(ctx: DaemonContext, task: Task, cause: unknown): Promise<void> {
  ctx.log.error("bot run not recorded", { taskId: task.id, message: errorMessage(cause) });
  await ctx.lifecycle.finish(task, "failed").catch((closing: unknown) => {
    ctx.log.error("bot run not closed", { taskId: task.id, message: errorMessage(closing) });
  });
}

/** Pick 11: a non-empty denial list means the run is waiting on the user; a clean exit is done. */
function endingOf(exit: Exit, spec: HeadlessRunSpec, ctx: DaemonContext, taskId: string): Ending {
  const parsed = parseQuietly(exit.stdout, spec, ctx, taskId);
  const base = {
    exitCode: exit.exitCode,
    sessionId: parsed?.sessionId ?? null,
    result: parsed?.result ?? null,
    needed: parsed?.denials ?? [],
  };
  if (exit.end === "timeout") {
    return { ...base, status: "failed", failure: "timeout" };
  }
  if (exit.end === "signal") {
    return { ...base, status: "stopped", failure: null };
  }
  if (exit.exitCode !== 0) {
    return { ...base, status: "failed", failure: "exit" };
  }
  if (parsed === null) {
    return { ...base, status: "failed", failure: "no-result" };
  }
  if (parsed.failed) {
    return { ...base, status: "failed", failure: "error" };
  }
  return { ...base, status: parsed.denials.length > 0 ? "waiting" : "done", failure: null };
}

/** A failed run may still have printed its session; output that does not parse is logged, not thrown. */
function parseQuietly(stdout: string, spec: HeadlessRunSpec, ctx: DaemonContext, taskId: string) {
  if (stdout.trim() === "") {
    return null;
  }
  try {
    return spec.parse(stdout);
  } catch (cause) {
    ctx.log.warn("bot run output not read", { taskId, message: errorMessage(cause) });
    return null;
  }
}

function runRecord(task: Task, bot: BotDefinition): RunRecord {
  return {
    taskId: task.id,
    bot: bot.name,
    status: "running",
    needed: [],
    failure: null,
    exitCode: null,
    sessionId: null,
    startedAt: now(),
    endedAt: null,
  };
}

function recordStatus(status: TaskStatus): RunRecord["status"] {
  return status === "queued" ? "running" : status;
}

function now(): string {
  return new Date().toISOString();
}
