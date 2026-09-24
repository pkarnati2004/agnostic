import { realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { type AgnosticPaths, isDirectory, type RepoListRow } from "@agnostic/core";
import type { Command } from "commander";
import type { CliContext } from "./context.js";
import { CliError } from "./error.js";

/** A repo, and the task the current directory belongs to when it is one of agn's worktrees. */
type Resolved = { repoId: string; taskId: string | null };

/** Short enough to type, long enough that two ids rarely collide in one workspace (ADR 004). */
const MIN_PREFIX = 3;

/**
 * ADR 012: `--repo` first, as a path when it looks like one and as an id or prefix otherwise; then
 * the worktree the shell is sitting in, which names its task as well; then the registered repo
 * whose path is the longest prefix of the current directory. Closed repos are resolved too, so
 * the daemon gets to say "repo <name> is closed" instead of the CLI saying it was never added.
 */
export async function resolveRepo(ctx: CliContext, flag: string | undefined): Promise<Resolved> {
  if (flag !== undefined) {
    const path = expand(ctx.cwd, flag);
    if (!looksLikePath(flag) && !(await isDirectory(path))) {
      return { repoId: flag, taskId: null };
    }
    const { repos } = await (await ctx.client()).listRepos({ all: true });
    const atPath = await repoAtPath(path, repos);
    if (atPath !== null) {
      return { repoId: atPath.id, taskId: null };
    }
    // `api` may be a repo's id or name and an unregistered directory in the cwd at once.
    return looksLikePath(flag) ? notRegistered(path, flag) : { repoId: flag, taskId: null };
  }
  const worktree = await worktreeTask(ctx.paths, await realpathOrSelf(ctx.cwd));
  if (worktree !== null) {
    return worktree;
  }
  return { repoId: await repoContaining(ctx, ctx.cwd), taskId: null };
}

/**
 * `resolveRepo` plus the registered row's path, which is where `.ag/` lives. A command that reads
 * or writes `.ag/` itself needs the checkout, not the worktree the shell happens to be in.
 */
export async function resolveRepoPath(
  ctx: CliContext,
  flag: string | undefined,
): Promise<{ repoId: string; path: string }> {
  const { repoId } = await resolveRepo(ctx, flag);
  const { repos } = await (await ctx.client()).listRepos({ all: true });
  const row = rowFor(repos, repoId);
  return { repoId: row.id, path: row.path };
}

/** The rule the daemon applies to `--repo <id>`: the exact id, else exactly one prefix match. */
function rowFor(repos: RepoListRow[], idOrPrefix: string): RepoListRow {
  const exact = repos.find((repo) => repo.id === idOrPrefix);
  if (exact !== undefined) {
    return exact;
  }
  const matches =
    idOrPrefix.length < MIN_PREFIX ? [] : repos.filter((repo) => repo.id.startsWith(idOrPrefix));
  if (matches.length > 1) {
    throw new CliError(`"${idOrPrefix}" matches ${matches.length} repos`, {
      code: "ambiguous-id",
      hint: `Type more of the id: ${matches.map((repo) => repo.id).join(", ")}`,
    });
  }
  const only = matches[0];
  if (only === undefined) {
    throw new CliError(`no repo matches "${idOrPrefix}"`, {
      code: "repo-not-found",
      hint: "Ids are ten characters and three are enough to pick one. Run `agn repos` to see them.",
    });
  }
  return only;
}

/** The registered repo a path belongs to; nested checkouts mean the longest match wins. */
export async function repoContaining(ctx: CliContext, path: string): Promise<string> {
  const repoId = await enclosingRepoId(ctx, await realpathOrSelf(path));
  if (repoId === null) {
    throw new CliError(`${path} is not inside a registered repo`, {
      code: "repo-not-resolved",
      hint: "Run `agn add .` here, or pass --repo <id or path>.",
    });
  }
  return repoId;
}

/** `~/.agnostic/worktrees/<repo>/<task>` is agn's own layout, so the path names both ids. */
export async function worktreeTask(paths: AgnosticPaths, cwd: string): Promise<Resolved | null> {
  const worktrees = await realpathOrSelf(paths.worktrees);
  const inside = relative(worktrees, cwd);
  if (inside.startsWith("..") || isAbsolute(inside) || inside === "") {
    return null;
  }
  const [repoId, taskId] = inside.split(sep);
  return repoId === undefined || taskId === undefined ? null : { repoId, taskId };
}

/** The task the argument names, or the task of the worktree the cwd is in; null when neither does. */
export async function worktreeTaskId(
  ctx: CliContext,
  argument: string | undefined,
): Promise<string | null> {
  return argument ?? (await worktreeTask(ctx.paths, await realpathOrSelf(ctx.cwd)))?.taskId ?? null;
}

/**
 * The task a task-scoped command works on: the argument, or the worktree the shell is in. Missing
 * both is the command line being incomplete, which exits 2 like any other usage error.
 */
export async function requireTaskId(
  ctx: CliContext,
  command: Command,
  argument: string | undefined,
): Promise<string> {
  const taskId = await worktreeTaskId(ctx, argument);
  if (taskId !== null) {
    return taskId;
  }
  return command.error(
    `error: agn ${command.name()} needs a task id, or a task worktree to run in`,
    { exitCode: 2, code: "commander.missingArgument" },
  );
}

/**
 * A repo the user named by path, id, id prefix or name, among the rows the caller already listed;
 * a command that resolves several refs asks the daemon once.
 */
export async function repoByRef(
  ctx: CliContext,
  ref: string,
  repos: RepoListRow[],
): Promise<RepoListRow> {
  const path = expand(ctx.cwd, ref);
  if (looksLikePath(ref) || (await isDirectory(path))) {
    const atPath = await repoAtPath(path, repos);
    if (atPath !== null) {
      return atPath;
    }
    if (looksLikePath(ref)) {
      return notRegistered(path, ref);
    }
  }
  const exact = repos.filter((repo) => repo.id === ref || repo.name === ref);
  const matches = exact.length > 0 ? exact : repos.filter((repo) => repo.id.startsWith(ref));
  const [only, second] = matches;
  if (only === undefined || second !== undefined) {
    throw new CliError(
      only === undefined ? `no repo is named ${ref}` : `${ref} names more than one repo`,
      { code: "repo-not-resolved", hint: "Pass the repo's id or path; `agn repos` lists both." },
    );
  }
  return only;
}

/** The registered repo at a path, compared by real path; null when none is. */
async function repoAtPath(path: string, repos: RepoListRow[]): Promise<RepoListRow | null> {
  const real = await realpathOrSelf(path);
  return repos.find((repo) => repo.path === real) ?? null;
}

async function notRegistered(path: string, ref: string): Promise<never> {
  throw new CliError(`${await realpathOrSelf(path)} is not a registered repo`, {
    code: "repo-not-registered",
    hint: `Run \`agn add ${ref}\` first.`,
  });
}

/** Nested checkouts are legal, so the longest path that is a prefix of the cwd wins. */
async function enclosingRepoId(ctx: CliContext, cwd: string): Promise<string | null> {
  const { repos } = await (await ctx.client()).listRepos({ all: true });
  const enclosing = repos
    .filter((repo) => contains(repo.path, cwd))
    .sort((a, b) => b.path.length - a.path.length);
  return enclosing[0]?.id ?? null;
}

/** A prefix only counts on a path boundary, or /tmp/repo would swallow /tmp/repo-other. */
function contains(parent: string, child: string): boolean {
  const inside = relative(parent, child);
  return !inside.startsWith("..") && !isAbsolute(inside);
}

function looksLikePath(flag: string): boolean {
  return flag.includes(sep) || flag === "." || flag === ".." || flag.startsWith("~");
}

function expand(cwd: string, flag: string): string {
  return flag.startsWith("~")
    ? resolve(homedir(), flag.slice(1).replace(/^\//, ""))
    : resolve(cwd, flag);
}

/** A path that does not exist yet is still worth comparing; it simply will not match a repo. */
async function realpathOrSelf(path: string): Promise<string> {
  return realpath(path).catch(() => path);
}
