import type { TaskListRow, TaskStepsResponse } from "@agnostic/core";
import { type DaemonClient, isLive } from "@agnostic/core/browser";
import { useCallback, useEffect, useState } from "react";

const LIVE_POLL_MS = 3_000;

export type TaskStepsState =
  | { kind: "loading" }
  | { kind: "ready"; data: TaskStepsResponse }
  | { kind: "unavailable" };

/**
 * Reads `GET /tasks/:id/steps` while a task view is active, refreshes on task changes, and polls
 * while the task is live so new turns, steps, and blocking TUI menus appear automatically.
 */
export function useTaskSteps(
  client: DaemonClient,
  task: TaskListRow,
  active: boolean,
): { state: TaskStepsState; refresh: () => void } {
  const [state, setState] = useState<TaskStepsState>({ kind: "loading" });
  const [tick, setTick] = useState(0);

  const refresh = useCallback(() => {
    setTick((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!active) {
      return;
    }
    let cancelled = false;
    void tick;
    void task.status;
    void task.updatedAt;
    const read = () => {
      client.taskSteps(task.id).then(
        (data) => {
          if (!cancelled) {
            setState({ kind: "ready", data });
          }
        },
        () => {
          if (!cancelled) {
            setState({ kind: "unavailable" });
          }
        },
      );
    };
    read();
    if (!isLive(task.status)) {
      return () => {
        cancelled = true;
      };
    }
    const timer = setInterval(read, LIVE_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [client, task.id, task.status, task.updatedAt, active, tick]);

  return { state, refresh };
}
