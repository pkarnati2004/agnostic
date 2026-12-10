import type { ConnectionRow } from "@agnostic/core";
import type { DaemonApiError, DaemonClient } from "@agnostic/core/browser";
import { useCallback, useEffect, useRef, useState } from "react";
import { asDaemonApiError } from "../api/error";

export type ConnectionsState = {
  /** Null until `GET /connections` first answers. */
  rows: ConnectionRow[] | null;
  /** `~/.agnostic/mcp.yaml` as the daemon names it. */
  file: string | null;
  error: DaemonApiError | null;
  refresh(): void;
};

/**
 * `GET /connections`, read when a reader opens and again after its own writes. A failed read keeps
 * the last rows and names the error. The bots that name a connection come from the page's `useBots`.
 */
export function useConnections(client: DaemonClient, open: boolean): ConnectionsState {
  const [rows, setRows] = useState<ConnectionRow[] | null>(null);
  const [file, setFile] = useState<string | null>(null);
  const [error, setError] = useState<DaemonApiError | null>(null);
  const [stamp, setStamp] = useState(0);
  // Answers can land out of order; only the newest read's is drawn.
  const latest = useRef(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `stamp` is why the read runs again.
  useEffect(() => {
    if (!open) {
      return;
    }
    const read = latest.current + 1;
    latest.current = read;
    client.listConnections().then(
      (response) => {
        if (latest.current === read) {
          setRows(response.connections);
          setFile(response.file);
          setError(null);
        }
      },
      (cause: unknown) => {
        if (latest.current === read) {
          setError(asDaemonApiError(cause));
        }
      },
    );
  }, [client, open, stamp]);

  const refresh = useCallback(() => setStamp((count) => count + 1), []);
  return { rows, file, error, refresh };
}
