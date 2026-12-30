import {
  type ApiErrorBody,
  CoreError,
  type CoreErrorOptions,
  describeIssues,
} from "@agnostic/core";
import type { z } from "zod";

export class DaemonError extends CoreError {
  constructor(message: string, opts: CoreErrorOptions) {
    super(message, opts);
    this.name = "DaemonError";
  }
}

/**
 * The single place a typed error becomes an HTTP status. Every code here is a `CoreError.code`
 * thrown by core, the ledger, the registry or the daemon, so the CLI prints the same string the
 * API returns. An ambiguous id prefix is the caller's request being under-specified, not a
 * conflict, so it is 400 and the candidates go in the hint (ADR 004).
 */
const statusByCode: Record<string, number> = {
  unauthorized: 401,
  // ADR 026: a page on another origin may not reach a daemon that answers on loopback.
  "origin-forbidden": 403,
  // A bot's limits refuse what the run asked for: a repo, a permission mode or a flag beyond them.
  "bot-repo-denied": 403,
  "bot-permission-denied": 403,
  "bot-flag-denied": 403,
  // A remote MCP client's limits refuse a tool, repo or flag.
  "client-tool-denied": 403,
  "client-repo-denied": 403,
  "client-flag-denied": 403,
  "not-found": 404,
  "repo-not-found": 404,
  "hook-unsupported": 404,
  "hook-task-unknown": 404,
  "task-not-found": 404,
  // No task carries this compare id, so there is no group to read or pick from.
  "compare-not-found": 404,
  // Nothing was built to serve: the route exists, the files do not.
  "ui-not-built": 404,
  "connection-not-found": 404,
  "secret-not-found": 404,
  // No `<memory>/bots/<name>.md`: `agn bot add <name>` writes one.
  "bot-not-found": 404,
  "memory-file-not-found": 404,
  "schedule-not-found": 404,
  "client-not-found": 404,
  "repo-exists": 409,
  "repo-id-registered": 409,
  // A task or a workspace is busy: the request was right, the moment was not.
  "folder-busy": 409,
  // A repo with a live task cannot be closed: the task would be hidden while it runs (ADR 032).
  "repo-busy": 409,
  // The mirror of that rule: nothing starts a task in a closed repo, because nothing would show it.
  "repo-closed": 409,
  // The repo's own folder is not on disk, so there is nowhere to run (ADR 034).
  "repo-missing": 409,
  // The repo was removed: `agn add` of its path brings the row, and its history, back.
  "repo-removed": 409,
  "task-active": 409,
  // Only a finished bot run has a result to mark read; anything else leaves the queue on its own.
  "task-not-a-run": 409,
  "run-not-finished": 409,
  "session-not-running": 409,
  "session-not-attachable": 409,
  // The harness is showing a screen only the user can answer, so agn typed nothing into the pane.
  "agent-not-ready": 409,
  // The worktree a task ran in is gone and so is the branch a resume would rebuild it from, so
  // there is nothing left to continue; a worktree gone on its own is rebuilt, not refused.
  "worktree-cleaned": 409,
  // The worktree still holds work no commit is keeping: the user decides, with --force or a commit.
  "worktree-unsaved": 409,
  // git would not remove the worktree a delete has to remove first, so no row was touched.
  "worktree-remove-failed": 409,
  // A generated file was written by hand, or two instructions files disagree: the user decides.
  "sync-conflict": 409,
  "init-ambiguous-source": 409,
  // Two repos declare the same Codex MCP server, and two tables of one name is an unparsable file.
  "mcp-codex-duplicate": 409,
  "mcp-codex-unwritable": 409,
  // A connection name is the key in mcp.yaml and in each agent's config, so it names one server.
  "connection-exists": 409,
  // macOS Keychain is locked (e.g. over SSH with no GUI login).
  "secret-store-locked": 409,
  // A bot file of that name is already there: the user edits it or removes it first.
  "bot-exists": 409,
  "init-source-generated": 409,
  // The parent's branch was deleted, so there is nothing for the next agent to continue from.
  "branch-gone": 409,
  // The editor is installed and did not start: the machine's state now, not the request's fault.
  "editor-failed": 409,
  // The machine has spent its ceiling for the window: the moment, not the request (ADR 036 Q9).
  "budget-exceeded": 409,
  // A folder repo has no git to read a diff from; `git init` is what changes that (ADR 001).
  "repo-not-git": 409,
  // The home repo holds bot runs only; `agn bot run` is what starts one there.
  "repo-home": 409,
  // No memory folder, so no bots: `agn memory init` is the next step.
  "memory-not-set": 409,
  "memory-file-changed": 409,
  "memory-file-exists": 409,
  // The bot has as many runs open as its maxRunning allows: the moment, not the request.
  "bot-max-running": 409,
  "client-exists": 409,
  "client-max-running": 409,
  "remote-tailscale-missing": 409,
  "remote-tailscale-signed-out": 409,
  "remote-https-disabled": 409,
  // A schedule fire found the bot at work: a fire never runs beside another run of its bot.
  "bot-run-open": 409,
  // An unattended run is still at work: a resume would start a second harness in its directory.
  "task-running-unattended": 409,
  // The profile's harness has no one-shot form that may act (pick 4), or it runs on a local server.
  "headless-run-unsupported": 409,
  // The repo has no origin, or one agn cannot open a pull request against: the repo's state.
  "remote-missing": 409,
  "remote-not-github": 409,
  // git would not move the branch - usually the remote is ahead. Nothing here can decide that.
  "push-rejected": 409,
  // There is nothing to open a pull request for yet, or nothing to open it against.
  "branch-empty": 409,
  "branch-is-base": 409,
  // No `base_branch`, no `origin/HEAD` and a detached checkout: agn will not guess what to diff.
  "base-unresolved": 409,
  // The session found under the path is already a task: the request was right, it is just done.
  "adopt-already-adopted": 409,
  // Nothing on this machine may write a spec: the user writes it themselves, or names a profile.
  "spec-writer-unavailable": 409,
  // The named profile's harness or route has no one-shot form: the same refusal from the registry.
  "headless-unsupported": 409,
  // The daemon reached out and the far side did not answer: neither a bad request nor a bug.
  "catalog-fetch-failed": 502,
  "spec-writer-failed": 502,
  // The harness ran and printed something its registry row cannot read.
  "headless-output-invalid": 502,
  // gh ran and refused: GitHub, not agn, decided. The compare page is still open to the user.
  "gh-failed": 502,
  // `/usr/bin/security` failed with something other than not-found or locked.
  "secret-store-failed": 502,
  // `tailscale serve` failed.
  "remote-serve-failed": 502,
  // git could not be asked - a lock, a timeout, a git that would not run. Nothing was decided and
  // nothing is wrong with the request, so the caller retries.
  "git-unavailable": 503,
  // A run.json agn wrote no longer parses: the file's state, reported like a ledger row that does
  // not match its type, not a request the caller can fix.
  "run-record-invalid": 500,
  "request-invalid": 400,
  "ambiguous-id": 400,
  "path-not-found": 400,
  "path-not-directory": 400,
  // The memory folder, or one of the subfolders init makes, is a file: the user names another.
  "memory-path-not-directory": 400,
  // A memory file path that is absolute, has a `..` segment, or follows a link out of the folder.
  "memory-path-outside": 400,
  "path-inside-worktrees": 400,
  // agn's own runs directory is the home repo already; registering it would make a second row.
  "path-is-home": 400,
  "ag-file-malformed": 400,
  "ag-file-invalid": 400,
  // A bot file that does not parse; the message names the file and the key.
  "bot-file-invalid": 400,
  // A trigger that cannot fire as written; the message names the field or flag.
  "schedule-trigger-invalid": 400,
  // A watch on a path that is not a folder, or on agn's own folder, which agn writes constantly.
  "schedule-watch-path-invalid": 400,
  // A bot names a connection mcp.yaml does not have.
  "bot-connection-unknown": 400,
  // Two workflows name the same role, and a harness has one agent file per name.
  "workflow-role-collision": 400,
  // One workflow, one file: the `name:` in the file and the file's own name have to agree.
  "workflow-name-mismatch": 400,
  // Nothing to generate from, or nothing to seed from: `agn init` is the next step either way.
  "instructions-missing": 400,
  "init-source-missing": 400,
  "invalid-profile-id": 400,
  "harness-unknown": 400,
  "profile-required": 400,
  // Nothing on this machine may run the task: preferences or a missing install, both the user's.
  "no-eligible-profile": 400,
  "harness-not-installed": 400,
  // Two of a compare's agents are the same profile, so one of them would prove nothing.
  "compare-profiles-duplicate": 400,
  // The task to keep has to be one of the compare's own; any other id is the caller's slip.
  "compare-not-sibling": 400,
  "hook-payload-invalid": 400,
  // A hook config agn will not read over or write into is the file's state, not a fault in agn.
  "hook-config-unreadable": 400,
  "hook-config-unwritable": 400,
  // An MCP target agn cannot merge into is that file's state, not a fault in the request.
  "mcp-target-unreadable": 400,
  // A credential written as a literal would sit in mcp.yaml; it belongs in the store as $NAME.
  "connection-literal-secret": 400,
  "secret-name-invalid": 400,
  "secret-name-reserved": 400,
  "secret-value-invalid": 400,
  "repo-required": 400,
  "hook-payload-too-large": 413,
  // The workspace shows a memory file whole, up to 1 MiB.
  "memory-file-too-large": 413,
  "base-invalid": 400,
  // An editor agn cannot see is the machine's state; the caller picks from the ones it can.
  "editor-not-found": 400,
  "editor-none": 400,
  "path-outside-repo": 400,
  "adopt-pid-not-found": 400,
  // Registry refusals are all "that combination cannot be launched", which is the caller's choice.
  "route-unsupported": 400,
  "provider-key-missing": 400,
  "server-not-found": 400,
};

export function httpStatus(code: string): number {
  return statusByCode[code] ?? 500;
}

/** Anything that is not one of our errors is a bug: the client learns nothing, the log learns all. */
export function errorBody(err: unknown): { status: number; body: ApiErrorBody } {
  if (!(err instanceof CoreError)) {
    return { status: 500, body: { error: { code: "internal", message: "internal error" } } };
  }
  return {
    status: httpStatus(err.code),
    body: {
      error: {
        code: err.code,
        message: err.message,
        ...(err.hint === undefined ? {} : { hint: err.hint }),
      },
    },
  };
}

/** The one 404 for a path nobody serves, whether it arrived as a request or as an upgrade. */
export function noRoute(path: string): DaemonError {
  return new DaemonError(`no route for ${path}`, {
    code: "not-found",
    hint: "Check the path against the agn API; a task's terminal is at /tasks/<id>/terminal.",
  });
}

/** Zod is the only thing that decides a request is malformed, so this is the only 400 for shape. */
export function requestInvalid(error: z.ZodError): DaemonError {
  return new DaemonError(`this request is not valid: ${describeIssues(error)}`, {
    code: "request-invalid",
    hint: "Check the field names and types against the agn API.",
    cause: error,
  });
}
