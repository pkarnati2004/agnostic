import { describe, expect, it, vi } from "vitest";
import { backend, call, REPO, TASK, USAGE } from "./tools-fixture.js";

describe("agn_wait", () => {
  it("polls until the task leaves queued/running and answers timedOut: false", async () => {
    let calls = 0;
    const host = {
      ...backend({
        getTask: vi.fn(async () => {
          calls += 1;
          const status = calls >= 3 ? ("waiting" as const) : ("running" as const);
          return { task: { ...TASK, status } };
        }),
        taskOutcome: vi.fn(async () => ({ task: TASK, outcome: null })),
        taskUsage: vi.fn(async () => ({
          task: TASK,
          usage: USAGE,
          billing: "subscription" as const,
        })),
      }),
      pollMs: 10,
    };

    const result = (await call(host, "agn_wait", { task: TASK.id, timeoutSeconds: 5 })) as {
      task: { status: string };
      timedOut: boolean;
    };
    expect(calls).toBe(3);
    expect(result.task.status).toBe("waiting");
    expect(result.timedOut).toBe(false);
  });

  it("answers timedOut: true when the task stays running past timeoutSeconds", async () => {
    const host = {
      ...backend({
        getTask: vi.fn(async () => ({ task: { ...TASK, status: "running" as const } })),
        taskOutcome: vi.fn(async () => ({ task: TASK, outcome: null })),
        taskUsage: vi.fn(async () => ({
          task: TASK,
          usage: USAGE,
          billing: "subscription" as const,
        })),
      }),
      pollMs: 50,
    };
    const result = (await call(host, "agn_wait", { task: TASK.id, timeoutSeconds: 1 })) as {
      timedOut: boolean;
    };
    expect(result.timedOut).toBe(true);
  });

  it("rejects timeoutSeconds outside 1-300", async () => {
    await expect(
      call(backend({}), "agn_wait", { task: TASK.id, timeoutSeconds: 301 }),
    ).rejects.toThrow();
  });
});

describe("agn_bot_run", () => {
  it("resolves repo when provided and forwards to client.runBot", async () => {
    const runBot = vi.fn(async () => ({
      task: { ...TASK, origin: "bot" as const, bot: "daily" },
      attach: null,
    }));
    const host = backend({ runBot });
    await call(host, "agn_bot_run", { bot: "daily", prompt: "go", repo: REPO.id });
    expect(runBot).toHaveBeenCalledWith("daily", { prompt: "go", repo: REPO.id });
  });
});
