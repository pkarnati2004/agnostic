import {
  type ApiErrorBody,
  RunRecordSchema,
  type RunResultResponse,
  type Task,
  type TaskResponse,
  TaskSchema,
} from "@agnostic/core";
import { afterEach, describe, expect, it } from "vitest";
import { type BotFixture, createBotDaemon } from "../test-bot.js";
import { questionTask, readQueue } from "../test-queue.js";

const DAILY = "---\nprofile: claude-code\n---\nRead the inbox.\n";

let fx: BotFixture;

afterEach(() => fx.close());

async function daily(): Promise<BotFixture> {
  fx = await createBotDaemon();
  await fx.writeBot("daily", DAILY);
  return fx;
}

async function settledRun(status: Task["status"], prompt?: string): Promise<Task> {
  const task = await fx.started("daily", prompt === undefined ? {} : { prompt });
  return await fx.settled(task.id, status);
}

const read = (id: string) => fx.daemon.request(`/tasks/${id}/read`, { method: "POST" });
const result = (id: string) => fx.daemon.request(`/tasks/${id}/result`);
const reads = (id: string) =>
  fx.daemon.ledger.events.forTask(id).filter((event) => event.kind === "task.read");

async function refused(response: Response, status: number, code: string): Promise<ApiErrorBody> {
  const body = (await response.json()) as ApiErrorBody;
  expect({ status: response.status, code: body.error.code }).toEqual({ status, code });
  return body;
}

describe("POST /tasks/:id/read", () => {
  it("takes a finished run off the queue once, and answers 200 again with no second mark", async () => {
    await daily();
    const done = await settledRun("done");
    const first = await read(done.id);
    expect(first.status).toBe(200);
    expect(((await first.json()) as TaskResponse).task).toMatchObject({ id: done.id });
    expect((await readQueue(fx.daemon)).rows).toEqual([]);

    expect((await read(done.id)).status).toBe(200);
    expect(reads(done.id)).toHaveLength(1);
  });

  it("refuses a blocked run with run-not-finished; a stop takes it off the queue", async () => {
    await daily();
    const blocked = await settledRun("waiting", "need permission");
    const body = await refused(await read(blocked.id), 409, "run-not-finished");
    expect(body.error.hint).toBe(
      `Run agn resume ${blocked.id} to answer it; it leaves the queue when it ends.`,
    );
    expect(reads(blocked.id)).toEqual([]);

    const stop = await fx.daemon.request(`/tasks/${blocked.id}/stop`, { method: "POST" });
    expect(stop.status).toBe(200);
    expect((await readQueue(fx.daemon)).rows).toEqual([]);
  });

  it("refuses a task no bot started with task-not-a-run", async () => {
    await daily();
    const question = await questionTask(fx.daemon, await fx.daemon.addRepo());
    expect((await readQueue(fx.daemon)).rows).toEqual([
      { kind: "question", task: expect.objectContaining({ id: question.id }) },
    ]);
    const body = await refused(await read(question.id), 409, "task-not-a-run");
    expect(body.error.hint).toContain(`agn attach ${question.id}`);
  });

  it("resolves a prefix, and answers ambiguous-id for one that matches two tasks", async () => {
    await daily();
    const done = await settledRun("done");
    expect((await read(done.id.slice(0, 5))).status).toBe(200);
    expect(reads(done.id)).toHaveLength(1);

    const repo = await fx.daemon.addRepo();
    for (const id of ["qqqa22222a", "qqqb22222b"]) {
      const now = new Date().toISOString();
      fx.daemon.ledger.tasks.insert(
        TaskSchema.parse({
          ...{ id, repoId: repo.id, title: "run", prompt: "p", profileId: done.profileId },
          ...{ worktreePath: null, branch: null, status: "done", origin: "bot", bot: "daily" },
          ...{ createdAt: now, updatedAt: now },
        }),
      );
    }
    await refused(await read("qqq"), 400, "ambiguous-id");
    await refused(await result("qqq"), 400, "ambiguous-id");
  });
});

describe("GET /tasks/:id/result", () => {
  it("answers the result text and the parsed record, and marks nothing", async () => {
    await daily();
    const done = await settledRun("done");
    const response = await result(done.id);
    expect(response.status).toBe(200);
    const body = (await response.json()) as RunResultResponse;
    expect(body.task).toMatchObject({ id: done.id, status: "done" });
    expect(body.result).toBe("fake bot result");
    expect(RunRecordSchema.parse(body.record)).toMatchObject({ status: "done", needed: [] });
    expect(reads(done.id)).toEqual([]);
  });

  it("answers nulls for an --attach run, which writes no run directory files", async () => {
    await daily();
    const attached = await fx.started("daily", { attach: true });
    const body = (await (await result(attached.id)).json()) as RunResultResponse;
    expect(body).toMatchObject({ record: null, result: null, task: { id: attached.id } });
    await fx.daemon.request(`/tasks/${attached.id}/stop`, { method: "POST" });
  });

  it("refuses a task no bot started with task-not-a-run", async () => {
    await daily();
    const question = await questionTask(fx.daemon, await fx.daemon.addRepo());
    await refused(await result(question.id), 409, "task-not-a-run");
  });
});

describe("the queue's paths", () => {
  it("serves nothing under /queue/", async () => {
    await daily();
    await refused(await fx.daemon.request("/queue/anything"), 404, "not-found");
  });
});
