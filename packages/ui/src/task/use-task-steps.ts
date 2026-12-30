import type { TaskListRow, TaskStepsResponse } from "@agnostic/core";
import type { DaemonClient } from "@agnostic/core/browser";
import { useCallback, useEffect, useState } from "react";

export type TaskStepsState =
  | { kind: "loading" }
  | { kind: "ready"; data: TaskStepsResponse }
  | { kind: "unavailable" };

/** Reads `GET /tasks/:id/steps` while a task tab is active and refreshes on task status changes. */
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
    return () => {
      cancelled = true;
    };
  }, [client, task.id, task.status, task.updatedAt, active, tick]);

  return { state, refresh };
}
