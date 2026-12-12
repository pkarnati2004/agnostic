import type { TaskResponse } from "./daemon-api.js";
import type { Json } from "./daemon-transport.js";
import type { QueueResponse, RunResultResponse } from "./queue-api.js";

export type QueueCalls = {
  /** What needs the user: questions, blocked runs and unread results, oldest first. */
  queue(): Promise<QueueResponse>;
  /** A bot run's run.json and result.md as written; reading them marks nothing. */
  runResult(id: string): Promise<RunResultResponse>;
  /** Takes a finished run's result off the queue; a second call writes nothing. */
  markRead(id: string): Promise<TaskResponse>;
};

export function queueCalls(json: Json): QueueCalls {
  const task = (id: string): string => `/tasks/${encodeURIComponent(id)}`;
  return {
    queue: () => json<QueueResponse>("GET", "/queue"),
    runResult: (id) => json<RunResultResponse>("GET", `${task(id)}/result`),
    markRead: (id) => json<TaskResponse>("POST", `${task(id)}/read`),
  };
}
