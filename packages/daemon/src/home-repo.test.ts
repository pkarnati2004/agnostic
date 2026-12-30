import { mkdir, mkdtemp, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { newId, type RepoListResponse, type Task } from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DaemonContext } from "./app.js";
import { assertNotHome, ensureHomeRepo } from "./home-repo.js";
import { withCurrentKind } from "./start-task.js";
import { createTestDaemon, type TestDaemon } from "./test-daemon.js";

let daemon: TestDaemon;
let ctx: DaemonContext;
let logged: string[];

beforeEach(async () => {
  daemon = await createTestDaemon();
  logged = [];
  const log = { info: (msg: string) => logged.push(msg) };
  ctx = { paths: daemon.paths, ledger: daemon.ledger, log } as unknown as DaemonContext;
});

afterEach(async () => {
  await daemon.close();
});

function post(path: string, body: unknown): Promise<Response> {
  return daemon.request(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function botRun(repoId: string): Task {
  const now = new Date().toISOString();
  return daemon.ledger.tasks.insert({
    id: newId(),
    repoId,
    title: "daily",
    prompt: "Run as instructed.",
    profileId: "claude-code:default:native",
    worktreePath: null,
    branch: null,
    status: "done",
    origin: "bot",
    baseCommit: null,
    compareId: null,
    bot: "daily",
    startedBy: null,
    createdAt: now,
    updatedAt: now,
  });
}

describe("ensureHomeRepo", () => {
  it("makes one home row at the runs directory, and finds it again by kind", async () => {
    const home = await ensureHomeRepo(ctx);
    expect(home).toMatchObject({ kind: "home", name: "home", path: daemon.paths.runs });
    expect((await stat(daemon.paths.runs)).isDirectory()).toBe(true);
    expect(await ensureHomeRepo(ctx)).toEqual(home);
    const [first, second] = await Promise.all([ensureHomeRepo(ctx), ensureHomeRepo(ctx)]);
    expect(first).toEqual(home);
    expect(second).toEqual(home);
    expect(daemon.ledger.repos.list().filter((repo) => repo.kind === "home")).toHaveLength(1);
  });

  it("moves the row to the current runs directory when AGNOSTIC_HOME moved, and logs it", async () => {
    const old = daemon.ledger.repos.insert({
      id: newId(),
      path: "/old/agnostic/runs",
      kind: "home",
      name: "home",
      addedAt: new Date().toISOString(),
      status: "active",
    });
    const home = await ensureHomeRepo(ctx);
    expect(home).toMatchObject({ id: old.id, path: daemon.paths.runs });
    expect(daemon.ledger.repos.get(old.id)?.path).toBe(daemon.paths.runs);
    expect(logged).toEqual(["home repo moved to the current runs directory"]);
    await ensureHomeRepo(ctx);
    expect(logged).toHaveLength(1);
  });

  it("is left alone by withCurrentKind, which would read a plain directory as a folder", async () => {
    const home = await ensureHomeRepo(ctx);
    expect(await withCurrentKind(ctx, home)).toEqual(home);
    expect(daemon.ledger.repos.get(home.id)?.kind).toBe("home");
  });
});

describe("assertNotHome", () => {
  it("refuses the home repo with repo-home and the bot hint, and passes any other kind", async () => {
    const home = await ensureHomeRepo(ctx);
    expect(() => assertNotHome(home, "start a task")).toThrowError(
      expect.objectContaining({ code: "repo-home", hint: expect.stringContaining("agn bot run") }),
    );
    expect(() => assertNotHome({ ...home, kind: "git" }, "start a task")).not.toThrow();
    expect(() => assertNotHome({ ...home, kind: "folder" }, "start a task")).not.toThrow();
  });
});

describe("the home repo over the API", () => {
  it("lists the home row with kind home, and its bot run with origin and bot", async () => {
    const home = await ensureHomeRepo(ctx);
    const run = botRun(home.id);
    const repos = (await (await daemon.request("/repos")).json()) as RepoListResponse;
    expect(repos.repos.find((repo) => repo.id === home.id)).toMatchObject({ kind: "home" });
    const response = await daemon.request(`/tasks/${run.id}`);
    expect(await response.json()).toMatchObject({ task: { origin: "bot", bot: "daily" } });
    expect(daemon.ledger.events.forTask(run.id)[0]).toMatchObject({
      kind: "task.created",
      payload: { task: { origin: "bot", bot: "daily" } },
    });
  });

  it("refuses a task, a compare, a handoff and changes on the home repo with repo-home", async () => {
    const home = await ensureHomeRepo(ctx);
    const run = botRun(home.id);
    const refusals = [
      await post(`/repos/${home.id}/tasks`, { prompt: "hello" }),
      await post(`/repos/${home.id}/compare`, { prompt: "hello", profiles: ["codex", "pi"] }),
      await post(`/tasks/${run.id}/handoff`, { profile: "codex" }),
      await daemon.request(`/tasks/${run.id}/changes`),
    ];
    for (const response of refusals) {
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ error: { code: "repo-home" } });
    }
  });

  it("points changes on a home run at its result.md", async () => {
    const home = await ensureHomeRepo(ctx);
    const run = botRun(home.id);
    const response = await daemon.request(`/tasks/${run.id}/changes`);
    expect(await response.json()).toMatchObject({
      error: {
        code: "repo-home",
        hint: expect.stringContaining(join(daemon.paths.runs, run.id, "result.md")),
      },
    });
  });

  it("refuses to close or remove the home repo, which every bot run looks up", async () => {
    const home = await ensureHomeRepo(ctx);
    for (const response of [
      await post(`/repos/${home.id}/close`, {}),
      await daemon.request(`/repos/${home.id}`, { method: "DELETE" }),
    ]) {
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        error: { code: "repo-home", hint: expect.stringContaining("agn's own and stays") },
      });
    }
    expect(daemon.ledger.repos.get(home.id)?.status).toBe("active");
  });

  it("refuses to adopt a session into the home repo", async () => {
    const home = await ensureHomeRepo(ctx);
    const response = await post(`/repos/${home.id}/adopt`, { path: daemon.paths.runs, pid: 1 });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: {
        code: "repo-home",
        hint: expect.stringContaining("a repo you added with `agn add`"),
      },
    });
    expect(daemon.ledger.tasks.list({ repoId: home.id })).toEqual([]);
  });

  it("refuses to register the runs directory, or a run directory in it, with path-is-home", async () => {
    await ensureHomeRepo(ctx);
    const inside = `${daemon.paths.runs}/${newId()}`;
    await mkdir(inside);
    for (const path of [daemon.paths.runs, inside]) {
      const response = await post("/repos", { path });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: "path-is-home" } });
    }
  });

  it("answers the hint that names agn bot run", async () => {
    const home = await ensureHomeRepo(ctx);
    const response = await post(`/repos/${home.id}/tasks`, { prompt: "hello" });
    expect(await response.json()).toMatchObject({
      error: { code: "repo-home", hint: expect.stringContaining("agn bot run") },
    });
    expect(daemon.ledger.tasks.list({ repoId: home.id })).toEqual([]);
  });

  it("still answers repo-not-git, not repo-home, for a folder repo", async () => {
    const folder = daemon.ledger.repos.insert({
      id: newId(),
      path: await mkdtemp(join(tmpdir(), "agn-folder-")),
      kind: "folder",
      name: "notes",
      addedAt: new Date().toISOString(),
      status: "active",
    });
    const run = botRun(folder.id);
    for (const response of [
      await post(`/repos/${folder.id}/compare`, { prompt: "hello", profiles: ["codex", "pi"] }),
      await daemon.request(`/tasks/${run.id}/changes`),
    ]) {
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ error: { code: "repo-not-git" } });
    }
  });

  it("registers an ordinary directory beside the runs directory", async () => {
    await ensureHomeRepo(ctx);
    const path = await mkdtemp(join(tmpdir(), "agn-plain-"));
    const response = await post("/repos", { path });
    expect(response.status).toBe(201);
  });
});
