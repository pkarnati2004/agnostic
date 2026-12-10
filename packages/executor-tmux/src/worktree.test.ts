import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  type AgnosticPaths,
  agnosticPaths,
  type PrepareInput,
  type ProcessLogEntry,
  type Repo,
  run,
  setProcessLog,
  type Task,
  worktreePath,
} from "@agnostic/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFolderRepo, createGitRepo, createHomeRepo, testTask } from "./test-repo.js";
import { createTestTmux, type TestTmux } from "./test-tmux.js";
import { branchName, cleanWorktree, parseWorktreeList, prepareWorktree } from "./worktree.js";

let tmux: TestTmux;
let paths: AgnosticPaths;

beforeAll(async () => {
  tmux = await createTestTmux();
  paths = tmux.paths;
});

afterAll(async () => {
  await tmux.cleanup();
});

function prepareInput(repo: Repo, task: Task, overrides: Partial<PrepareInput> = {}): PrepareInput {
  return {
    task,
    repo,
    base: null,
    branch: null,
    branchPrefix: null,
    setupCommand: null,
    logFile: null,
    ...overrides,
  };
}

async function currentBranch(path: string): Promise<string> {
  return (await run("git", ["-C", path, "branch", "--show-current"])).stdout.trim();
}

/** Records every process core's `run`/`spawn` start while `body` runs, so a test can assert none of
 * them was `git`. */
async function processesDuring<T>(body: () => Promise<T>): Promise<{
  result: T;
  entries: ProcessLogEntry[];
}> {
  const entries: ProcessLogEntry[] = [];
  setProcessLog((entry) => entries.push(entry));
  try {
    const result = await body();
    return { result, entries };
  } finally {
    setProcessLog(null);
  }
}

// branchName reads only the id, so one repo stands in for every case here.
const repo: Repo = {
  id: "r7k2m4pqrs",
  path: "/tmp",
  kind: "git",
  name: "x",
  addedAt: "",
  status: "active",
};

describe("branchName", () => {
  it("slugs the title and keeps the task id", () => {
    const task = testTask(repo, { id: "t3n9v2wxyz", title: "Add a --verbose flag to the CLI!" });
    expect(branchName(task)).toBe("agn/add-a-verbose-flag-to-the-cli-t3n9v2wxyz");
  });

  it("cuts a long title at 40 characters and leaves no trailing dash", () => {
    const long = testTask(repo, {
      id: "t3n9v2wxyz",
      title: "Rewrite the recommender scoring so that every profile is ranked",
    });
    expect(branchName(long)).toBe("agn/rewrite-the-recommender-scoring-so-that-t3n9v2wxyz");
    expect(branchName(long).split("/")[1]?.length).toBeLessThanOrEqual(40 + "-t3n9v2wxyz".length);
  });

  it("falls back to `task` when nothing survives the slug", () => {
    expect(branchName(testTask(repo, { id: "t3n9v2wxyz", title: "!!!" }))).toBe(
      "agn/task-t3n9v2wxyz",
    );
  });

  it("takes the repo's own prefix", () => {
    const task = testTask(repo, { id: "t3n9v2wxyz", title: "Fix it" });
    expect(branchName(task, "feat/")).toBe("feat/fix-it-t3n9v2wxyz");
  });
});

describe("parseWorktreeList", () => {
  it("maps each worktree path to its branch, and a detached head to null", () => {
    const porcelain = [
      "worktree /Users/dev/code/agnostic",
      "HEAD abc123",
      "branch refs/heads/main",
      "",
      "worktree /Users/dev/.agnostic/worktrees/r/t",
      "HEAD def456",
      "detached",
      "",
    ].join("\n");
    expect(parseWorktreeList(porcelain)).toEqual(
      new Map([
        ["/Users/dev/code/agnostic", "main"],
        ["/Users/dev/.agnostic/worktrees/r/t", null],
      ]),
    );
  });
});

describe("prepareWorktree", () => {
  it("creates the worktree at the path core names, on the task's branch", async () => {
    const repo = await createGitRepo();
    const task = testTask(repo);
    const prepared = await prepareWorktree(paths, prepareInput(repo, task));
    expect(prepared).toEqual({
      cwd: worktreePath(paths, repo.id, task.id),
      branch: `agn/add-a-verbose-flag-to-the-cli-${task.id}`,
      baseCommit: (await run("git", ["-C", repo.path, "rev-parse", "HEAD"])).stdout.trim(),
    });
    expect(await currentBranch(prepared.cwd)).toBe(prepared.branch);
    const list = (await run("git", ["-C", repo.path, "worktree", "list"])).stdout;
    expect(list).toContain(prepared.cwd);
  });

  it("is idempotent: a second prepare reuses the worktree it already made", async () => {
    const repo = await createGitRepo();
    const task = testTask(repo);
    const first = await prepareWorktree(paths, prepareInput(repo, task));
    await writeFile(join(first.cwd, "work-in-progress.txt"), "the agent's edit\n");
    const second = await prepareWorktree(paths, prepareInput(repo, task));
    // The base is reported by the prepare that chose it; a reuse has nothing new to say.
    expect(second).toEqual({ ...first, baseCommit: null });
    expect(await readFile(join(first.cwd, "work-in-progress.txt"), "utf8")).toContain("edit");
  });

  it("branches from a ref when the daemon passes one", async () => {
    const repo = await createGitRepo();
    await run("git", ["-C", repo.path, "checkout", "-q", "-b", "release"]);
    await writeFile(join(repo.path, "release.txt"), "shipped\n");
    await run("git", ["-C", repo.path, "add", "release.txt"]);
    await run("git", [
      "-C",
      repo.path,
      "-c",
      "user.email=t@agn.test",
      "-c",
      "user.name=agn test",
      "commit",
      "-q",
      "-m",
      "release",
    ]);
    await run("git", ["-C", repo.path, "checkout", "-q", "main"]);
    const prepared = await prepareWorktree(
      paths,
      prepareInput(repo, testTask(repo), { base: "release" }),
    );
    await expect(stat(join(prepared.cwd, "release.txt"))).resolves.toBeTruthy();
  });

  it("branches from an explicit commit, not from the working tree", async () => {
    const repo = await createGitRepo();
    const head = (await run("git", ["-C", repo.path, "rev-parse", "HEAD"])).stdout.trim();
    await writeFile(join(repo.path, "uncommitted.txt"), "not yet\n");
    const prepared = await prepareWorktree(
      paths,
      prepareInput(repo, testTask(repo), { base: head }),
    );
    await expect(stat(join(prepared.cwd, "uncommitted.txt"))).rejects.toThrowError();
  });

  it("tells the user to commit first when the repo has none", async () => {
    const repo = await createGitRepo({ commits: false });
    await expect(prepareWorktree(paths, prepareInput(repo, testTask(repo)))).rejects.toMatchObject({
      name: "ExecutorError",
      code: "worktree-failed",
      hint: expect.stringContaining("first commit"),
    });
  });

  it("names the base it could not resolve", async () => {
    const repo = await createGitRepo();
    await expect(
      prepareWorktree(paths, prepareInput(repo, testTask(repo), { base: "no-such-ref" })),
    ).rejects.toMatchObject({
      code: "worktree-failed",
      message: expect.stringContaining("no-such-ref"),
    });
  });

  it("refuses a path that is occupied by something that is not our worktree", async () => {
    const repo = await createGitRepo();
    const task = testTask(repo);
    await mkdir(worktreePath(paths, repo.id, task.id), { recursive: true });
    await expect(prepareWorktree(paths, prepareInput(repo, task))).rejects.toMatchObject({
      code: "worktree-occupied",
    });
  });

  it("runs in place for a folder repo, with no branch and no git call", async () => {
    const repo = await createFolderRepo();
    const { result: prepared, entries } = await processesDuring(() =>
      prepareWorktree(paths, prepareInput(repo, testTask(repo))),
    );
    expect(prepared).toEqual({ cwd: repo.path, branch: null, baseCommit: null });
    expect(entries.map((entry) => entry.command)).not.toContain("git");
    await expect(stat(join(repo.path, ".git"))).rejects.toThrowError();
  });
});

describe("home repo", () => {
  it("prepares the run directory under the repo path, twice, with no branch and no git call", async () => {
    const home = await createHomeRepo();
    const task = testTask(home);
    const expected = { cwd: join(home.path, task.id), branch: null, baseCommit: null };
    const { result: prepared, entries } = await processesDuring(() =>
      prepareWorktree(paths, prepareInput(home, task)),
    );
    expect(prepared).toEqual(expected);
    expect((await stat(prepared.cwd)).isDirectory()).toBe(true);
    await writeFile(join(prepared.cwd, "result.md"), "done\n");
    expect(await prepareWorktree(paths, prepareInput(home, task))).toEqual(expected);
    expect(entries.map((entry) => entry.command)).not.toContain("git");
  });

  it("cleans nothing: the run directory and its result stay", async () => {
    const home = await createHomeRepo();
    const task = testTask(home);
    const { cwd } = await prepareWorktree(paths, prepareInput(home, task));
    await writeFile(join(cwd, "result.md"), "done\n");
    await cleanWorktree(paths, { task, repo: home, deleteBranch: true });
    expect(await readdir(cwd)).toEqual(["result.md"]);
  });

  it("keeps a result.md already in the run directory when prepared again, and runs no git on clean", async () => {
    const home = await createHomeRepo();
    const task = testTask(home);
    const { cwd } = await prepareWorktree(paths, prepareInput(home, task));
    await writeFile(join(cwd, "result.md"), "kept\n");
    await prepareWorktree(paths, prepareInput(home, task));
    const { entries } = await processesDuring(() =>
      cleanWorktree(paths, { task, repo: home, deleteBranch: false }),
    );
    expect(entries).toEqual([]);
    expect(await readFile(join(cwd, "result.md"), "utf8")).toBe("kept\n");
    expect(await readdir(home.path)).toEqual([task.id]);
  });

  it("gives two runs of one home repo two directories", async () => {
    const home = await createHomeRepo();
    const first = testTask(home, { id: "t3n9v2wxyz" });
    const second = testTask(home, { id: "t4p8q2wxyz" });
    const a = await prepareWorktree(paths, prepareInput(home, first));
    const b = await prepareWorktree(paths, prepareInput(home, second));
    expect(a.cwd).not.toBe(b.cwd);
    expect((await readdir(home.path)).sort()).toEqual(["t3n9v2wxyz", "t4p8q2wxyz"]);
  });
});

describe("setup_command", () => {
  it("runs in the new worktree and writes its output to the task log", async () => {
    const repo = await createGitRepo();
    const task = testTask(repo);
    const logFile = join(paths.logs, "tasks", `${task.id}.log`);
    const prepared = await prepareWorktree(
      paths,
      prepareInput(repo, task, { setupCommand: "pwd && echo installed > deps.txt", logFile }),
    );
    expect(await readFile(join(prepared.cwd, "deps.txt"), "utf8")).toBe("installed\n");
    expect(await readFile(logFile, "utf8")).toContain(prepared.cwd);
  });
});

describe("agnosticPaths", () => {
  it("keeps worktrees under the home the executor was built with", () => {
    expect(worktreePath(agnosticPaths("/tmp/home"), "r", "t")).toBe("/tmp/home/worktrees/r/t");
  });
});
