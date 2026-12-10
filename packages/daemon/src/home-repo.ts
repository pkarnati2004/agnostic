import { mkdir } from "node:fs/promises";
import { newId, type Repo } from "@agnostic/core";
import type { DaemonContext } from "./app.js";
import { DaemonError } from "./error.js";

/**
 * The one repo row per machine that bot runs with no repo belong to, so every screen and command
 * that lists tasks by repo shows them under `home`. Found by kind, made on the first run that needs
 * it. The lookup and the insert run with no await between them, so two runs arriving at once
 * cannot both insert.
 */
export async function ensureHomeRepo(ctx: DaemonContext): Promise<Repo> {
  await mkdir(ctx.paths.runs, { recursive: true });
  const found = ctx.ledger.repos.list().find((repo) => repo.kind === "home");
  if (found === undefined) {
    return insertHomeRepo(ctx);
  }
  if (found.path === ctx.paths.runs) {
    return found;
  }
  // AGNOSTIC_HOME moved: the row follows it, or every new run would land under the old home.
  ctx.log.info("home repo moved to the current runs directory", {
    from: found.path,
    to: ctx.paths.runs,
  });
  return ctx.ledger.repos.update(found.id, { path: ctx.paths.runs });
}

function insertHomeRepo(ctx: DaemonContext): Repo {
  return ctx.ledger.repos.insert({
    id: newId(),
    path: ctx.paths.runs,
    kind: "home",
    name: "home",
    addedAt: new Date().toISOString(),
    status: "active",
  });
}

/** What a close or a remove of the home row is told; every bot run looks the row up. */
export const HOME_STAYS_HINT =
  "The home repo is agn's own and stays; `agn repo close` and `agn repo remove` are for repos you added.";

/**
 * Tasks, compares, handoffs, changes and adopted sessions are for a repo the user registered, not
 * for bot runs; and the home row is never closed or removed. The hint says what to do instead,
 * which depends on what was asked.
 */
export function assertNotHome(
  repo: Repo,
  action: string,
  hint = "Run `agn bot run <name>` to start a run there.",
): void {
  if (repo.kind !== "home") {
    return;
  }
  throw new DaemonError(`${repo.name} holds bot runs only, so it cannot ${action}`, {
    code: "repo-home",
    hint,
  });
}
