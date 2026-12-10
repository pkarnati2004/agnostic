import { dirname } from "node:path";
import { ExecaError } from "execa";
import { ProcessError } from "./error.js";

const OUTPUT_TAIL_LINES = 20;
const TIMEOUT_HINT = "Raise timeoutMs or run the command by hand to see where it hangs.";

/** Opening the log happens before the spawn, so its failure is still "the command did not start". */
export function logFileError(
  command: string,
  args: string[],
  file: string,
  cause: unknown,
): ProcessError {
  return new ProcessError(
    `${describe(command, args)} was not started: its log file ${file} could not be opened`,
    {
      code: "process-log-file",
      hint: `Check that ${dirname(file)} is a directory you can write to.`,
      command,
      args,
      exitCode: null,
      stderr: "",
      cause,
    },
  );
}

/**
 * `timedOut` is for a run whose deadline `process.ts` kept itself: the group it signalled reads to
 * execa as a plain signal.
 */
export function toProcessError(
  command: string,
  args: string[],
  cause: unknown,
  timedOut = false,
): ProcessError {
  if (!(cause instanceof ExecaError)) {
    return new ProcessError(`${describe(command, args)} could not be run`, {
      code: "process-failed",
      command,
      args,
      exitCode: null,
      stderr: "",
      cause,
    });
  }
  const stderr = tail(outputText(cause.stderr));
  const exitCode = cause.exitCode ?? null;
  const { code, summary, hint } = classify(command, cause, exitCode, timedOut);
  const detail = stderr ? `\n${stderr}` : "";
  return new ProcessError(`${describe(command, args)} ${summary}${detail}`, {
    code,
    hint,
    command,
    args,
    exitCode,
    stderr,
    // Whole, not tailed: stdout never enters the message, and `git diff --no-index` answers a
    // patch of any length here with exit 1.
    stdout: outputText(cause.stdout),
    cause,
  });
}

/** The child exited on its own after the group's deadline had signalled it, so this is a timeout. */
export function groupTimeoutError(
  command: string,
  args: string[],
  result: { stdout: unknown; stderr: unknown; exitCode?: number },
): ProcessError {
  const stderr = tail(outputText(result.stderr));
  return new ProcessError(`${describe(command, args)} timed out`, {
    code: "process-timeout",
    hint: TIMEOUT_HINT,
    command,
    args,
    exitCode: result.exitCode ?? null,
    stderr,
    stdout: outputText(result.stdout),
  });
}

/** Nothing here asks execa for lines or buffers, so both streams come back as text or not at all. */
export function outputText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function classify(
  command: string,
  error: ExecaError,
  exitCode: number | null,
  timedOut: boolean,
): { code: string; summary: string; hint?: string } {
  if (error.code === "ENOENT") {
    return {
      code: "process-not-found",
      summary: "was not found",
      hint: `Install ${command} or pass its full path.`,
    };
  }
  if (error.timedOut || timedOut) {
    return {
      code: "process-timeout",
      summary: "timed out",
      hint: TIMEOUT_HINT,
    };
  }
  if (error.signal) {
    return { code: "process-signal", summary: `was killed by ${error.signal}` };
  }
  return { code: "process-failed", summary: `exited with code ${exitCode ?? "unknown"}` };
}

function describe(command: string, args: string[]): string {
  return args.length > 0 ? `${command} ${args.join(" ")}` : command;
}

function tail(output: string): string {
  return output.split("\n").slice(-OUTPUT_TAIL_LINES).join("\n").trim();
}
