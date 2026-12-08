import type { Task } from "@agnostic/core";
import type { DaemonApiError, DaemonClient } from "@agnostic/core/browser";
import { useCallback, useEffect, useReducer, useState } from "react";
import { asDaemonApiError } from "../api/error";
import { useNotices } from "./notice-store";
import type { NoticeHost, TaskAction, TaskNotice, TaskNotices } from "./task-notices";
import {
  type ConnectionState,
  EMPTY_WORKSPACE,
  REFETCH_KINDS,
  type WorkspaceAction,
  type WorkspaceState,
  workspaceReducer,
} from "./workspace-state";

/** Which task the click was about, and where its answer belongs. */
export type ActionScope = { taskId: string; action: TaskAction; host: NoticeHost };

export type Workspace = {
  state: WorkspaceState;
  /** Set by the bootstrap only: a page that never loaded has no task to say so on. */
  error: DaemonApiError | null;
  /** The latest failure per task, each one shown where it was asked for. */
  notices: TaskNotices;
  /** Returns the task the call answered with, or undefined when it failed. */
  act(
    scope: ActionScope,
    run: (client: DaemonClient) => Promise<Task | undefined>,
  ): Promise<Task | undefined>;
  /** A row that already arrived whole (the run the composer made); nothing here can fail. */
  put(task: Task): void;
  /** Drops the feed and opens it again, with the snapshot read first: the banner's Retry. */
  retry(): void;
};

/** The page's one connection to the daemon: a snapshot, then the feed, for as long as it is open. */
export function useWorkspace(client: DaemonClient): Workspace {
  const [state, dispatch] = useReducer(workspaceReducer, EMPTY_WORKSPACE);
  const [error, setError] = useState<DaemonApiError | null>(null);
  // Counts the Retries: a new value is what makes the effect drop the feed and open another one.
  const [attempt, setAttempt] = useState(0);
  const { notices, failed, cleared } = useNotices<Omit<TaskNotice, "at">>();

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` is why the effect re-runs.
  useEffect(() => {
    const abort = new AbortController();
    followWorkspace(client, dispatch, abort.signal).catch((cause: unknown) => {
      if (!abort.signal.aborted) {
        setError(asDaemonApiError(cause));
      }
    });
    return () => abort.abort();
  }, [client, attempt]);

  const act = useCallback(
    async (scope: ActionScope, run: (client: DaemonClient) => Promise<Task | undefined>) => {
      try {
        const task = await run(client);
        if (task !== undefined) {
          dispatch({ type: "task", task });
        }
        cleared(scope.taskId);
        return task;
      } catch (cause) {
        failed(scope.taskId, {
          action: scope.action,
          host: scope.host,
          error: asDaemonApiError(cause),
        });
        return undefined;
      }
    },
    [client, cleared, failed],
  );

  const put = useCallback((task: Task) => dispatch({ type: "task", task }), []);

  const retry = useCallback(() => {
    setError(null);
    dispatch({ type: "connection", state: "connecting" });
    setAttempt((count) => count + 1);
  }, []);

  return { state, error, notices, act, put, retry };
}

/** The bootstrap and the feed behind the hook: both snapshots, then every event after the cursor. */
export async function followWorkspace(
  client: DaemonClient,
  dispatch: (action: WorkspaceAction) => void,
  signal: AbortSignal,
): Promise<void> {
  const [repos, tasks] = await Promise.all([
    client.listRepos({ all: true }),
    client.listAllTasks(),
  ]);
  // Each snapshot is at least as new as its own cursor, so the feed resumes from the older of the
  // two; an event in both a snapshot and the replay is applied once (ADR 030).
  const cursor = Math.min(repos.cursor, tasks.cursor);
  dispatch({ type: "loaded", repos: repos.repos, tasks: tasks.tasks, cursor });
  const known = new Set(tasks.tasks.map((task) => task.id));
  const onState = (connection: ConnectionState) =>
    dispatch({ type: "connection", state: connection });
  for await (const event of client.events(cursor, signal, onState)) {
    dispatch({ type: "event", event });
    const id = event.taskId;
    if (id === undefined) {
      continue;
    }
    // A created task arrives whole; the kinds that change more than they carry are re-read.
    if (event.kind === "task.created") {
      known.add(id);
      continue;
    }
    if (!REFETCH_KINDS.has(event.kind) && known.has(id)) {
      continue;
    }
    // A row that has gone is not a reason to stop reading the feed.
    const response = await client.getTask(id).catch(() => null);
    if (response !== null) {
      known.add(id);
      dispatch({ type: "task", task: response.task });
    }
  }
}
