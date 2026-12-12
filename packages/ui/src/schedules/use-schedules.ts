import type { ScheduleRow } from "@agnostic/core";
import type { DaemonApiError, DaemonClient } from "@agnostic/core/browser";
import { useCallback, useEffect, useRef, useState } from "react";
import { asDaemonApiError } from "../api/error";

export type SchedulesState = {
  /** Null until `GET /schedules` first answers. */
  schedules: ScheduleRow[] | null;
  error: DaemonApiError | null;
  refresh(): void;
};

/**
 * `GET /schedules`, the page's one read of it: on mount, each time the stamp moves, and on
 * `refresh()` after the page's own writes. The stamp is the workspace reducer's `scheduleStamp`,
 * which every `schedule.*` event moves. A failed read keeps the last rows and names the error.
 */
export function useSchedules(client: DaemonClient, stamp: number): SchedulesState {
  const [schedules, setSchedules] = useState<ScheduleRow[] | null>(null);
  const [error, setError] = useState<DaemonApiError | null>(null);
  const [asked, setAsked] = useState(0);
  // Answers can land out of order; only the newest read's is drawn.
  const latest = useRef(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `stamp` and `asked` are why it runs again.
  useEffect(() => {
    const read = latest.current + 1;
    latest.current = read;
    client.listSchedules().then(
      (response) => {
        if (latest.current === read) {
          setSchedules(response.schedules);
          setError(null);
        }
      },
      (cause: unknown) => {
        if (latest.current === read) {
          setError(asDaemonApiError(cause));
        }
      },
    );
  }, [client, stamp, asked]);

  const refresh = useCallback(() => setAsked((count) => count + 1), []);
  return { schedules, error, refresh };
}
