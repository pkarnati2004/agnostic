import { run } from "@agnostic/core";
import { afterEach, describe, expect, it } from "vitest";
import { resumeTask } from "./resume-task.js";
import { fixtureCatalog, fixtureDetection } from "./test-detection.js";
import { fixtureTask, recommendContext } from "./test-recommend-context.js";

let cleanup: (() => Promise<void>) | null = null;

afterEach(async () => {
  await cleanup?.();
  cleanup = null;
});

async function deadPid(): Promise<number> {
  let pid = 0;
  await run("sh", ["-c", "exit 0"], { onSpawn: (started) => (pid = started) });
  return pid;
}

describe("agn resume on an unattended run whose harness has exited before its runner finished", () => {
  it("is refused while the run is tracked, so the runner's late finish cannot settle a resumed row", async () => {
    const { ctx, repo, close } = await recommendContext(fixtureDetection(), await fixtureCatalog());
    cleanup = close;
    let launched = false;
    const held = {
      ...ctx,
      lifecycle: { ...ctx.lifecycle, isTracked: () => true },
      executor: {
        ...ctx.executor,
        launch: () => {
          launched = true;
          return Promise.reject(new Error("a resume must not launch here"));
        },
      },
    };
    const task = fixtureTask({
      repoId: repo.id,
      origin: "bot",
      status: "running",
      session: {
        harness: "claude-code",
        sessionId: null,
        tmuxSession: null,
        tmuxSocket: null,
        launchId: null,
        pid: await deadPid(),
        cwd: repo.path,
        lastSeenAt: new Date().toISOString(),
      },
    });

    await expect(resumeTask(held, task)).rejects.toMatchObject({ code: "task-running-unattended" });
    expect(launched).toBe(false);
  });
});
