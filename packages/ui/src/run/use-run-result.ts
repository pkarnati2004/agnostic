import type { RunResultResponse, TaskListRow } from "@agnostic/core";
import type { DaemonApiError, DaemonClient } from "@agnostic/core/browser";
import { useCallback, useEffect, useRef, useState } from "react";
import { asDaemonApiError } from "../api/error";

export type RunResult = {
  response: RunResultResponse | null;
  error: DaemonApiError | null;
  /** A read is in flight; Refresh waits for it rather than stacking another. */
  pending: boolean;
  refresh: () => void;
};

/**
 * `GET /tasks/:id/result`, read on mount, each time the task's status or `updatedAt` moves, and on
 * `refresh()`. A failed read keeps the last answer on screen beside the error.
 */
export function useRunResult(
  client: DaemonClient,
  task: Pick<TaskListRow, "id" | "status" | "updatedAt">,
): RunResult {
  const [response, setResponse] = useState<RunResultResponse | null>(null);
  const [error, setError] = useState<DaemonApiError | null>(null);
  const [pending, setPending] = useState(true);
  const [asked, setAsked] = useState(0);
  // Answers can land out of order; only the newest read's is drawn. The cleanup moves it on too, so
  // an answer that lands after the task changed or the view unmounted is dropped.
  const latest = useRef(0);
  const { id, status, updatedAt } = task;

  // biome-ignore lint/correctness/useExhaustiveDependencies: `status`, `updatedAt` and `asked` are why the read runs again.
  useEffect(() => {
    const read = latest.current + 1;
    latest.current = read;
    setPending(true);
    client.runResult(id).then(
      (answer) => {
        if (latest.current === read) {
          setResponse(answer);
          setError(null);
          setPending(false);
        }
      },
      (cause: unknown) => {
        if (latest.current === read) {
          setError(asDaemonApiError(cause));
          setPending(false);
        }
      },
    );
    return () => {
      latest.current += 1;
    };
  }, [client, id, status, updatedAt, asked]);

  const refresh = useCallback(() => setAsked((count) => count + 1), []);
  return { response, error, pending, refresh };
}
