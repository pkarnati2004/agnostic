import type { ResumeTaskResponse, RunResultResponse } from "@agnostic/core";
import { afterEach, describe, expect, it } from "vitest";
import { type BotFixture, createBotDaemon } from "./test-bot.js";
import { readQueue } from "./test-queue.js";
import { typeToAgent } from "./test-task-run.js";
import { seedTranscript } from "./test-transcript.js";

const DAILY = "---\nprofile: claude-code\n---\nRead the inbox.\n";

let fx: BotFixture;

afterEach(() => fx.close());

/** A run blocked on a refused Bash call: run.json says waiting, and so does the row. */
async function blockedRun(): Promise<string> {
  fx = await createBotDaemon();
  await fx.writeBot("daily", DAILY);
  const task = await fx.started("daily", { prompt: "need permission" });
  await fx.settled(task.id, "waiting");
  return task.id;
}

describe("a run.json an agn resume left behind", () => {
  it("does not make a resumed run that ended done a result", async () => {
    const id = await blockedRun();
    await seedTranscript(fx.daemon, "fake-bot-1");
    const response = await fx.daemon.request(`/tasks/${id}/resume`, { method: "POST" });
    const { task } = (await response.json()) as ResumeTaskResponse;
    expect(task.status).toBe("running");

    await typeToAgent(fx.daemon, task, "exit");
    await fx.settled(id, "done");
    expect((await fx.record(id)).status).toBe("waiting");
    expect((await readQueue(fx.daemon)).rows).toEqual([]);
    // The route still answers the file as the runner wrote it.
    const result = (await (
      await fx.daemon.request(`/tasks/${id}/result`)
    ).json()) as RunResultResponse;
    expect(result.record?.status).toBe("waiting");
  });

  it("lists a resumed run that asks again as a question, not blocked", async () => {
    const id = await blockedRun();
    await seedTranscript(fx.daemon, "fake-bot-1");
    expect((await fx.daemon.request(`/tasks/${id}/resume`, { method: "POST" })).status).toBe(200);
    const stop = await fx.daemon.request("/hooks/claude-code", {
      method: "POST",
      headers: { "content-type": "application/json", "x-agn-task-id": id },
      body: JSON.stringify({ hook_event_name: "Stop" }),
    });
    expect(stop.status).toBe(200);
    expect((await fx.record(id)).status).toBe("waiting");
    expect((await readQueue(fx.daemon)).rows).toEqual([
      { kind: "question", task: expect.objectContaining({ id, status: "waiting" }) },
    ]);
  });
});
