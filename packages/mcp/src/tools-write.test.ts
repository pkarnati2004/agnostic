import {
  CoreError,
  DaemonApiError,
  type HandoffTaskRequest,
  type RunTaskRequest,
} from "@agnostic/core";
import { describe, expect, it } from "vitest";
import { toolError } from "./tool.js";
import { backend, call, OTHER_REPO, TASK } from "./tools-fixture.js";

describe("agn_run", () => {
  it("sends the body to the resolved repo, without the repo argument", async () => {
    const sent: { repoId: string; body: RunTaskRequest }[] = [];
    const on = backend({
      runTask: (repoId, body) => {
        sent.push({ repoId, body });
        return Promise.resolve({ task: TASK });
      },
    });
    const response = await call(on, "agn_run", {
      prompt: "add a --verbose flag",
      repo: "r7k",
      skipTests: true,
    });
    expect(sent).toEqual([
      { repoId: "r7k", body: { prompt: "add a --verbose flag", skipTests: true } },
    ]);
    expect(response).toEqual({ task: TASK });
  });

  it("takes the backend's default repo when none is named", async () => {
    const sent: string[] = [];
    const on = backend(
      {
        runTask: (repoId) => {
          sent.push(repoId);
          return Promise.resolve({ task: TASK });
        },
      },
      { repoId: OTHER_REPO.id },
    );
    await call(on, "agn_run", { prompt: "add a flag" });
    expect(sent).toEqual([OTHER_REPO.id]);
  });

  it("hands on the backend's refusal when it has no repo to default to", async () => {
    const on = {
      ...backend({}),
      resolveRepo: () =>
        Promise.reject(new CoreError("no repo here", { code: "repo-not-resolved" })),
    };
    const cause = await call(on, "agn_run", { prompt: "add a flag" }).catch((err: unknown) => err);
    expect(cause).toMatchObject({ code: "repo-not-resolved" });
  });

  it("forwards every field of a full request, and nothing but them, to the resolved repo", async () => {
    const sent: RunTaskRequest[] = [];
    const on = backend({
      runTask: (_repoId, body) => {
        sent.push(body);
        return Promise.resolve({ task: TASK });
      },
    });
    const full = {
      prompt: "add a --verbose flag",
      title: "add --verbose",
      profile: "claude-code",
      model: "opus",
      base: "main",
      intent: "refactor" as const,
      skipTests: true,
      spec: "add a --verbose flag that prints extra lines",
      acceptance: "the flag exists and prints extra lines",
      ignoreBudget: true,
      repo: "r7k",
    };
    await call(on, "agn_run", full);
    const { repo: _repo, ...body } = full;
    expect(sent).toEqual([body]);
  });
});

describe("agn_handoff", () => {
  it("hands off the backend's default task", async () => {
    const sent: { id: string; profile: string }[] = [];
    const on = backend(
      {
        handoffTask: (id, body) => {
          sent.push({ id, profile: body.profile });
          return Promise.resolve({ task: TASK, parent: TASK });
        },
      },
      { taskId: TASK.id },
    );
    await call(on, "agn_handoff", { profile: "codex" });
    expect(sent).toEqual([{ id: TASK.id, profile: "codex" }]);
  });

  it("forwards every field of a full request, and nothing but them", async () => {
    const sent: HandoffTaskRequest[] = [];
    const on = backend(
      {
        handoffTask: (_id, body) => {
          sent.push(body);
          return Promise.resolve({ task: TASK, parent: TASK });
        },
      },
      { taskId: TASK.id },
    );
    const full = {
      profile: "codex",
      note: "tests pass; the auth flow still needs a look",
      ignoreBudget: true,
      task: "t3n",
    };
    await call(on, "agn_handoff", full);
    expect(sent).toEqual([{ profile: "codex", note: full.note, ignoreBudget: true }]);
  });
});

describe("agn_stop", () => {
  it("stops the task it was given", async () => {
    const asked: string[] = [];
    const on = backend({
      stopTask: (id) => {
        asked.push(id);
        return Promise.resolve({ task: { ...TASK, status: "stopped" } });
      },
    });
    await call(on, "agn_stop", { task: "t3n" });
    expect(asked).toEqual(["t3n"]);
  });

  it("takes the backend's default task when none is named", async () => {
    const asked: string[] = [];
    const on = backend(
      {
        stopTask: (id) => {
          asked.push(id);
          return Promise.resolve({ task: { ...TASK, status: "stopped" } });
        },
      },
      { taskId: TASK.id },
    );
    await call(on, "agn_stop");
    expect(asked).toEqual([TASK.id]);
  });

  it("says a task is needed when the backend has no default task", async () => {
    const on = backend({});
    const cause = await call(on, "agn_stop").catch((err: unknown) => err);
    const result = toolError(cause);
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("task-required");
    expect(result.content[0].text).toContain("agn_stop needs a task id");
  });

  it("hands the daemon's own refusal on as an isError result", async () => {
    const on = backend({
      stopTask: () =>
        Promise.reject(
          new DaemonApiError("no task matches nope", {
            code: "task-not-found",
            hint: "Run `agn status --all`.",
            status: 404,
          }),
        ),
    });
    const cause = await call(on, "agn_stop", { task: "nope" }).catch((err: unknown) => err);
    expect(toolError(cause).content[0].text).toBe(
      "task-not-found: no task matches nope\nhint: Run `agn status --all`.",
    );
  });
});

describe("agn_resume", () => {
  it("answers with the attach command and attaches nothing", async () => {
    const attach = { kind: "tmux" as const, argv: ["tmux", "attach", "-t", "agn-t3n9v2wxyz"] };
    const on = backend({
      resumeTask: () => Promise.resolve({ task: TASK, via: "native", attach, recreatedFrom: null }),
    });
    // Nothing attaches here: the answer is the argv alone.
    expect(await call(on, "agn_resume", { task: "t3n" })).toMatchObject({ attach });
  });
});
