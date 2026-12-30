import {
  isDirectory,
  RegisterRepoRequestSchema,
  type RegisterRepoResponse,
  type RemoveRepoResponse,
  type Repo,
  RepoListQuerySchema,
  type RepoListResponse,
  type RepoListRow,
  type RepoResponse,
  readRepoConfig,
} from "@agnostic/core";
import { Hono } from "hono";
import type { DaemonContext } from "../app.js";
import { requestInvalid } from "../error.js";
import { assertNotHome, HOME_STAYS_HINT } from "../home-repo.js";
import { registerRepo } from "../register-repo.js";
import { removeRepo } from "../remove-repo.js";
import { refuseWhileBusy } from "../repo-busy.js";
import { resolveRepoId } from "../resolve-id.js";

export function repoRoutes(ctx: DaemonContext): Hono {
  return new Hono()
    .get("/repos", async (c) => {
      const query = RepoListQuerySchema.safeParse(c.req.query());
      if (!query.success) {
        throw requestInvalid(query.error);
      }
      return c.json(await readRepoList(ctx, query.data.all));
    })
    .post("/repos", async (c) => {
      // A body that is not JSON at all is the same mistake as a body with the wrong fields.
      const parsed = RegisterRepoRequestSchema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) {
        throw requestInvalid(parsed.error);
      }
      const body: RegisterRepoResponse = await registerRepo(ctx.ledger, ctx.paths, parsed.data);
      return c.json(body, body.created ? 201 : 200);
    })
    .post("/repos/:id/close", async (c) => {
      const repo = resolveRepoId(ctx.ledger, c.req.param("id"));
      assertNotHome(repo, "be closed", HOME_STAYS_HINT);
      // A session that died without a hook must not hold a repo open, so reconcile before looking.
      await ctx.lifecycle.reconcileAll();
      const body: RepoResponse = ctx.ledger.transaction(() => {
        refuseWhileBusy(ctx, repo);
        return { repo: ctx.ledger.repos.update(repo.id, { status: "archived" }) };
      });
      return c.json(body);
    })
    .post("/repos/:id/open", (c) => {
      const repo = resolveRepoId(ctx.ledger, c.req.param("id"));
      const body: RepoResponse = { repo: ctx.ledger.repos.update(repo.id, { status: "active" }) };
      return c.json(body);
    })
    .delete("/repos/:id", async (c) => {
      const repo = resolveRepoId(ctx.ledger, c.req.param("id"));
      const body: RemoveRepoResponse = await removeRepo(ctx, repo);
      return c.json(body);
    });
}

/** Reads the active (or active + archived) repos with cursor and config/path metadata. */
export async function readRepoList(ctx: DaemonContext, all = false): Promise<RepoListResponse> {
  const filter = all ? { status: ["active", "archived"] as const } : { status: "active" as const };
  const snapshot = ctx.ledger.transaction(() => {
    const cursor = ctx.ledger.events.latestId();
    return { repos: ctx.ledger.repos.list(filter), cursor };
  });
  return {
    repos: await Promise.all(snapshot.repos.map(row)),
    cursor: snapshot.cursor,
  };
}

/**
 * The CLI never opens a repo's files, so the test command travels with the repo it belongs to. A
 * repo whose config is missing, malformed or no longer on disk still lists, with no command and
 * with `pathPresent` false - one stat per row, outside the read transaction (ADR 034).
 */
async function row(repo: Repo): Promise<RepoListRow> {
  const testCommand = await readRepoConfig(repo.path).then(
    (config) => config?.testCommand ?? null,
    () => null,
  );
  return { ...repo, testCommand, pathPresent: await isDirectory(repo.path) };
}
