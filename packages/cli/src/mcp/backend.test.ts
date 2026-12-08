import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type AgnosticPaths, agnosticPaths, type RepoListRow } from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestContext } from "../test-context.js";
import { cliBackend } from "./backend.js";

const REPO: RepoListRow = {
  id: "r7k2m4pqrs",
  path: "/work/api",
  kind: "git",
  name: "api",
  addedAt: "2026-09-11T10:00:00.000Z",
  status: "active",
  testCommand: null,
  pathPresent: true,
};

const OTHER_REPO: RepoListRow = { ...REPO, id: "z9q8w7e6r5", path: "/work/web", name: "web" };

const TASK_ID = "t3n9v2wxyz";

const listRepos = () => Promise.resolve({ repos: [REPO, OTHER_REPO], cursor: 1 });

let root: string;
let paths: AgnosticPaths;

// A home of its own per test, because the cwd under it is how the backend reads its defaults.
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "agn-mcp-")));
  paths = agnosticPaths(join(root, "home"));
});

afterEach(() => rm(root, { recursive: true, force: true }));

function backendIn(cwd: string) {
  return cliBackend(createTestContext({ client: { listRepos }, cwd, paths }).ctx);
}

/** The worktree of the task, which names both its repo and itself. */
function worktree(): string {
  return join(paths.worktrees, REPO.id, TASK_ID);
}

describe("cliBackend resolveRepo", () => {
  it("passes a named id or prefix through", async () => {
    expect(await backendIn(root).resolveRepo("r7k")).toBe("r7k");
  });

  it("takes the repo from the worktree it runs in", async () => {
    expect(await backendIn(worktree()).resolveRepo(undefined)).toBe(REPO.id);
  });

  it("resolves the repo the cwd sits in, outside any worktree", async () => {
    expect(await backendIn(`${REPO.path}/nested`).resolveRepo(undefined)).toBe(REPO.id);
  });

  it("refuses when the cwd is outside every registered repo and none is named", async () => {
    const cause = await backendIn("/nowhere/near/a/repo")
      .resolveRepo(undefined)
      .catch((err: unknown) => err);
    expect(cause).toMatchObject({ code: "repo-not-resolved" });
  });
});

describe("cliBackend defaultTaskId", () => {
  it("is the task of the worktree it runs in", async () => {
    expect(await backendIn(worktree()).defaultTaskId()).toBe(TASK_ID);
  });

  it("is null outside a worktree", async () => {
    expect(await backendIn(root).defaultTaskId()).toBeNull();
  });
});

describe("cliBackend client", () => {
  it("asks the context for the daemon only when a call needs it", async () => {
    let asked = 0;
    const { ctx } = createTestContext({ client: { listRepos }, cwd: root, paths });
    const client = ctx.client;
    ctx.client = () => {
      asked += 1;
      return client();
    };
    const backend = cliBackend(ctx);
    expect(asked).toBe(0);
    expect(await backend.client.listRepos()).toEqual({ repos: [REPO, OTHER_REPO], cursor: 1 });
    expect(asked).toBe(1);
  });
});
