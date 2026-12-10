import type { QueueRow } from "@agnostic/core";
import type { DaemonClient } from "@agnostic/core/browser";
import { useEffect, useRef, useState } from "react";

/**
 * What needs the user, as `GET /queue` answers it, read on mount and again each time the stamp
 * moves. The stamp is the workspace reducer's `queueStamp`, which the feed bumps on every event
 * that can add or take away a row, and the snapshot a Retry reads bumps it too. A read that fails
 * keeps the last rows on screen: an empty strip would say nothing needs you.
 */
export function useQueue(client: DaemonClient, stamp: number): { rows: QueueRow[] } {
  const [rows, setRows] = useState<QueueRow[]>([]);
  // Answers can land out of order; only the newest read's is drawn.
  const latest = useRef(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `stamp` is why the read runs again.
  useEffect(() => {
    const read = latest.current + 1;
    latest.current = read;
    client.queue().then(
      (response) => {
        if (latest.current === read) {
          setRows(response.rows);
        }
      },
      // The feed banner already says when agnd is down; the strip keeps what it last drew.
      () => undefined,
    );
  }, [client, stamp]);

  return { rows };
}

/**
 * Opening a finished bot run is reading it: when the task in front is a `result` row's task, the
 * page marks it read, from whichever list it was opened. Once per finish (the row's `updatedAt`),
 * so a run that is resumed and finishes again is marked again. The task in front includes a tab
 * restored at reload, so a result left open in that tab is marked read when the page loads. A
 * refused mark is logged and leaves the row in the queue, where the user can see it is unread.
 */
export function useReadOnOpen(
  client: DaemonClient,
  rows: QueueRow[],
  selectedId: string | null,
): void {
  const marked = useRef(new Set<string>());

  useEffect(() => {
    const row = rows.find((one) => one.kind === "result" && one.task.id === selectedId);
    if (row === undefined) {
      return;
    }
    const key = `${row.task.id}@${row.task.updatedAt}`;
    if (marked.current.has(key)) {
      return;
    }
    marked.current.add(key);
    const id = row.task.id;
    client.markRead(id).catch((cause: unknown) => {
      console.warn("could not mark run read", id, cause);
    });
  }, [client, rows, selectedId]);
}
