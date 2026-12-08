import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { Repo } from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { errorOf, type FakeSessions, fakeSessions, seedAdopted } from "./test-adopt.js";
import { createTestDaemon, type TestDaemon } from "./test-daemon.js";

let daemon: TestDaemon;
let agents: FakeSessions;

beforeEach(async () => {
  daemon = await createTestDaemon({ tmux: true });
  agents = fakeSessions(daemon);
});

afterEach(async () => {
  await agents.killAll();
  await daemon.close();
});

/**
 * The adopt runs its own detection, and under load `ps` or `lsof` can miss a pid the listing just
 * saw; that refusal is adopt-pid-not-found, and nothing was written, so the test asks again. Any
 * other answer, and any request or parse error, fails the test at once.
 */
async function adoptOnceSeen(repo: Repo, pid: number): Promise<number> {
  const deadline = Date.now() + 20_000;
  for (;;) {
    const response = await daemon.request(`/repos/${repo.id}/adopt`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path: repo.path, pid }),
    });
    if (response.status === 201) {
      return response.status;
    }
    const { code } = (await errorOf(response)).error;
    if (response.status !== 400 || code !== "adopt-pid-not-found") {
      throw new Error(`the adopt answered ${response.status} ${code}`);
    }
    if (Date.now() >= deadline) {
      throw new Error(`the adopt of pid ${pid} still answered 400 ${code} after 20000ms`);
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

describe("GET /repos/:id/sessions", () => {
  it("lists the agents running under a path, in tmux or not, and drops one-shots", async () => {
    const repo = await daemon.addRepo();
    const bare = await agents.outsideTmux(join(repo.path, "sub"));
    await agents.outsideTmux(join(repo.path, "sub"), ["-p", "one shot"]);
    await agents.underTmux(join(repo.path, "other"), "manual");

    const sessions = await agents.waitForCount(repo, repo.path, 2);
    const outside = sessions.find((session) => session.pid === bare);
    const inside = sessions.find((session) => session.tmux !== null);
    expect(outside?.harness).toBe("claude-code");
    expect(outside?.tmux).toBeNull();
    expect(inside?.tmux?.session).toBe("manual");
    expect(inside?.tmux?.socket).toBe(daemon.launch?.socketName);
  });

  it("lists the candidate that is not adopted yet and drops the one that is", async () => {
    const repo = await daemon.addRepo();
    const taken = await agents.outsideTmux(join(repo.path, "sub"));
    const free = await agents.outsideTmux(join(repo.path, "other"));
    await agents.waitForCount(repo, repo.path, 2);
    expect(await adoptOnceSeen(repo, taken)).toBe(201);

    // One of the two is a task now; the list is still an answer, not the already-adopted refusal.
    const sessions = await agents.waitForCount(repo, repo.path, 1);
    expect(sessions.map((session) => session.pid)).toEqual([free]);
  });

  it("names the task that owns the path when detection cannot see its process", async () => {
    const repo = await daemon.addRepo();
    // A live process detection never reports as a harness, the way a real one goes missing when
    // the process table or `lsof` answers too late to matter.
    const cwd = join(repo.path, "sub");
    await mkdir(cwd, { recursive: true });
    const task = seedAdopted(daemon, repo, process.pid, cwd);

    const response = await agents.list(repo, repo.path);

    expect(response.status).toBe(409);
    const body = await errorOf(response);
    expect(body.error.code).toBe("adopt-already-adopted");
    expect(body.error.message).toContain(task.id);
  });

  it("refuses a path that is not inside the repo", async () => {
    const repo = await daemon.addRepo();
    const response = await daemon.request(
      `/repos/${repo.id}/sessions?path=${encodeURIComponent(daemon.paths.home)}`,
    );
    expect(response.status).toBe(400);
    expect((await errorOf(response)).error.code).toBe("path-outside-repo");
  });
});
