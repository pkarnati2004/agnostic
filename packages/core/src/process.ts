import { closeSync, mkdirSync, openSync } from "node:fs";
import { dirname } from "node:path";
import {
  ExecaError,
  execa,
  type Options,
  type ResultPromise,
  type StdoutStderrOption,
} from "execa";
import { ProcessError } from "./error.js";
import { groupTimeoutError, logFileError, outputText, toProcessError } from "./process-error.js";
import { groupDeadline, signalGroup } from "./process-group.js";

export type ProcessOptions = {
  cwd?: string;
  env?: Record<string, string>;
  inheritEnv?: boolean;
  timeoutMs?: number;
  input?: string;
  /** Survive the parent exiting; the caller still has to `unref()` the returned subprocess. */
  detached?: boolean;
  /** Ignore stdin and append both output streams to this file, for a process nobody is watching. */
  logFile?: string;
  /** Hand the terminal over: the child reads the user's keyboard and draws on their screen. */
  stdio?: "inherit";
  /**
   * Called once the child exists, before it exits; `run` alone, since `spawn` returns the pid. A
   * throw kills the child and `run` rejects with what was thrown.
   */
  onSpawn?: (pid: number) => void;
  /**
   * `run` alone: the child leads a process group of its own. The timeout signals the whole group,
   * and so does the child's exit, so the commands and servers a harness started end with it.
   */
  ownGroup?: boolean;
};

/** What the process log records: never the environment, never a byte of output. */
export type ProcessLogEntry = {
  command: string;
  args: string[];
  cwd?: string;
  exitCode: number | null;
  durationMs: number;
};

export type RunResult = {
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
};

let processLog: ((entry: ProcessLogEntry) => void) | null = null;

/** The daemon installs its logger here at start; nothing else in agnostic writes process lines. */
export function setProcessLog(sink: ((entry: ProcessLogEntry) => void) | null): void {
  processLog = sink;
}

function report(
  command: string,
  args: string[],
  opts: ProcessOptions,
  started: number,
  exitCode: number | null,
): void {
  processLog?.({
    command,
    args,
    ...(opts.cwd === undefined ? {} : { cwd: opts.cwd }),
    exitCode,
    durationMs: Date.now() - started,
  });
}

/**
 * pnpm exports dozens of `npm_*` variables; they confuse harnesses that read them as their own.
 * `ELECTRON_RUN_AS_NODE` is how the desktop app runs agnd under its own binary; an agent that ran
 * Electron with it set would get Node instead.
 */
export function scrubEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  const scrubbed: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined || key.startsWith("npm_") || key === "ELECTRON_RUN_AS_NODE") {
      continue;
    }
    scrubbed[key] = value;
  }
  return scrubbed;
}

/** `execa` spawns before it returns, so by then the child holds the log's descriptor and we can't. */
function start(command: string, args: string[], opts: ProcessOptions): ResultPromise {
  let prepared: { options: Options; closeLog: () => void };
  try {
    prepared = execaOptions(opts);
  } catch (cause) {
    throw logFileError(command, args, opts.logFile ?? "", cause);
  }
  try {
    return execa(command, args, prepared.options);
  } finally {
    prepared.closeLog();
  }
}

function execaOptions(opts: ProcessOptions): { options: Options; closeLog: () => void } {
  const inherited = scrubEnv(opts.inheritEnv === false ? {} : process.env);
  const { streams, closeLog } = outputOptions(opts);
  return {
    options: {
      cwd: opts.cwd,
      env: { ...inherited, ...opts.env },
      extendEnv: false,
      // A group's deadline is `run`'s own, since execa's timeout signals the child alone.
      timeout: opts.ownGroup === true ? undefined : opts.timeoutMs,
      input: opts.input,
      // A detached child is what node makes the leader of a new process group.
      detached: opts.detached === true || opts.ownGroup === true,
      stripFinalNewline: true,
      ...streams,
    },
    closeLog,
  };
}

/** A log file and an inherited terminal are two answers to the same question; the file wins. */
function outputOptions(opts: ProcessOptions): { streams: Options; closeLog: () => void } {
  if (opts.logFile !== undefined) {
    return redirect(opts.logFile);
  }
  const streams = opts.stdio === "inherit" ? ({ stdio: "inherit" } as const) : {};
  return { streams, closeLog: () => undefined };
}

/**
 * The file as the child's own fd 1 and 2. execa's `{file}` target is a stream in *this* process at
 * the end of a pipe, so a detached child - agnd - loses everything it writes once the process that
 * launched it exits: console lines, a stack trace, the reason it died. O_APPEND because the daemon
 * keeps its own handle on the same file for the structured log.
 */
function redirect(file: string): { streams: Options; closeLog: () => void } {
  mkdirSync(dirname(file), { recursive: true });
  const fd = openSync(file, "a");
  // execa's types name only fd 1 and 2, its own streams; node gives the child any open descriptor.
  const target = fd as StdoutStderrOption;
  return {
    streams: { stdin: "ignore", stdout: target, stderr: target },
    closeLog: () => closeSync(fd),
  };
}

export async function run(
  command: string,
  args: string[] = [],
  opts: ProcessOptions = {},
): Promise<RunResult> {
  const startedAt = Date.now();
  const failed = (error: ProcessError): ProcessError => {
    report(command, args, opts, startedAt, error.exitCode);
    return error;
  };
  let subprocess: ResultPromise;
  try {
    subprocess = start(command, args, opts);
  } catch (cause) {
    // `start` already says what it means when the log file is the thing that failed.
    throw failed(cause instanceof ProcessError ? cause : toProcessError(command, args, cause));
  }
  const pid = subprocess.pid;
  const deadline =
    opts.ownGroup === true && pid !== undefined ? groupDeadline(pid, opts.timeoutMs) : null;
  if (pid !== undefined) {
    notifySpawn(subprocess, pid, opts, () => {
      deadline?.clear();
      report(command, args, opts, startedAt, null);
    });
    if (opts.ownGroup === true) {
      // At the exit, not after the await: a tool still holding stdout would hold the await too.
      subprocess.once("exit", () => signalGroup(pid, "SIGTERM"));
    }
  }
  try {
    const result = await subprocess;
    if (deadline?.timedOut === true) {
      // A child that trapped the SIGTERM and exited 0 still ran out of time, as execa would say.
      throw groupTimeoutError(command, args, result);
    }
    report(command, args, opts, startedAt, result.exitCode ?? 0);
    return {
      stdout: outputText(result.stdout),
      stderr: outputText(result.stderr),
      exitCode: result.exitCode ?? 0,
      durationMs: Date.now() - startedAt,
    };
  } catch (cause) {
    if (cause instanceof ProcessError) {
      throw failed(cause);
    }
    throw failed(toProcessError(command, args, cause, deadline?.timedOut === true));
  } finally {
    deadline?.clear();
  }
}

/**
 * A caller whose own bookkeeping failed has nobody left to wait on the child, so it must not keep
 * running with the work it was handed; its rejection is expected and dropped.
 */
function notifySpawn(
  subprocess: ResultPromise,
  pid: number,
  opts: ProcessOptions,
  abandon: () => void,
): void {
  try {
    opts.onSpawn?.(pid);
  } catch (cause) {
    abandon();
    if (opts.ownGroup === true) {
      signalGroup(pid, "SIGKILL");
    } else {
      subprocess.kill("SIGKILL");
    }
    subprocess.catch(() => undefined);
    throw cause;
  }
}

/** For callers that need the live streams (tmux, `git worktree`); they own the failure handling. */
export function spawn(
  command: string,
  args: string[] = [],
  opts: ProcessOptions = {},
): ResultPromise {
  const startedAt = Date.now();
  const subprocess = start(command, args, opts);
  subprocess.then(
    (result) => report(command, args, opts, startedAt, result.exitCode ?? 0),
    (cause: unknown) => report(command, args, opts, startedAt, exitCodeOf(cause)),
  );
  return subprocess;
}

function exitCodeOf(cause: unknown): number | null {
  return cause instanceof ExecaError ? (cause.exitCode ?? null) : null;
}
