import type { BotRow, ConnectionRow } from "@agnostic/core";
import type { DaemonApiError, DaemonClient } from "@agnostic/core/browser";
import { useCallback, useEffect, useRef, useState } from "react";
import { asDaemonApiError } from "../api/error";

export type ConnectionsState = {
  /** Null until `GET /connections` first answers. */
  rows: ConnectionRow[] | null;
  /** `~/.agnostic/mcp.yaml` as the daemon names it. */
  file: string | null;
  /** The bots, for "used by"; null until read and after a `memory-not-set` refusal. */
  bots: BotRow[] | null;
  error: DaemonApiError | null;
  refresh(): void;
};

/**
 * `GET /connections` and `GET /bots`, read when the section opens and again after its own writes.
 * A failed connections read keeps the last rows and names the error. A `memory-not-set` refusal
 * of the bots read empties "used by", since a machine with no memory folder has no bots to name;
 * any other bots failure keeps the last bots.
 */
export function useConnections(client: DaemonClient, open: boolean): ConnectionsState {
  const [rows, setRows] = useState<ConnectionRow[] | null>(null);
  const [file, setFile] = useState<string | null>(null);
  const [bots, setBots] = useState<BotRow[] | null>(null);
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
    client.listBots().then(
      (response) => {
        if (latest.current === read) {
          setBots(response.bots);
        }
      },
      (cause: unknown) => {
        // No memory folder means no bots; any other failure leaves the last answer drawn.
        if (latest.current === read && asDaemonApiError(cause).code === "memory-not-set") {
          setBots(null);
        }
      },
    );
  }, [client, open, stamp]);

  const refresh = useCallback(() => setStamp((count) => count + 1), []);
  return { rows, file, bots, error, refresh };
}
