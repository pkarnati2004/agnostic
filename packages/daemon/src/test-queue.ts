import {
  type HookResponse,
  newId,
  type QueueResponse,
  type Repo,
  type Task,
  TaskSchema,
} from "@agnostic/core";
import type { TestDaemon } from "./test-daemon.js";

// Not part of the package's exports: the queue tests' readers and their one non-bot task.

export async function readQueue(daemon: TestDaemon): Promise<QueueResponse> {
  const response = await daemon.request("/queue");
  if (response.status !== 200) {
    throw new Error(`GET /queue answered ${response.status}: ${await response.text()}`);
  }
  return (await response.json()) as QueueResponse;
}

/**
 * An ordinary task moved to waiting by a Stop hook, as `hook-receiver.test.ts` does. Its session
 * has no pane and this test's own pid, so a reconcile finds it alive and the row stays waiting.
 */
export async function questionTask(daemon: TestDaemon, repo: Repo, id = newId()): Promise<Task> {
  const now = new Date().toISOString();
  daemon.ledger.tasks.insert(
    TaskSchema.parse({
      id,
      repoId: repo.id,
      title: "a question",
      prompt: "ask me",
      profileId: "claude-code:default:native",
      worktreePath: null,
      branch: null,
      status: "queued",
      createdAt: now,
      updatedAt: now,
    }),
  );
  daemon.ledger.tasks.start(id, {
    branch: null,
    baseCommit: null,
    session: {
      harness: "claude-code",
      sessionId: null,
      tmuxSession: null,
      tmuxSocket: null,
      launchId: null,
      pid: process.pid,
      cwd: repo.path,
      lastSeenAt: now,
    },
  });
  const response = await daemon.request("/hooks/claude-code", {
    method: "POST",
    headers: { "content-type": "application/json", "x-agn-task-id": id },
    body: JSON.stringify({ hook_event_name: "Stop" }),
  });
  if (response.status !== 200) {
    throw new Error(`the Stop hook answered ${response.status}: ${await response.text()}`);
  }
  return ((await response.json()) as HookResponse).task;
}
