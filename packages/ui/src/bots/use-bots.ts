import type { BotRow } from "@agnostic/core";
import type { DaemonApiError, DaemonClient } from "@agnostic/core/browser";
import { useCallback, useEffect, useRef, useState } from "react";
import { asDaemonApiError } from "../api/error";

export type BotsState = {
  /** Null until `GET /bots` first answers; empty once it says no memory folder is set. */
  bots: BotRow[] | null;
  /** `<memory>/bots` as the daemon names it. */
  folder: string | null;
  error: DaemonApiError | null;
  refresh(): void;
  /** Puts a row the page just wrote into the list, by name, then reads the list again. */
  adopt(row: BotRow): void;
};

/**
 * `GET /bots`, the page's one read of it: on mount, each time the stamp moves, and on `refresh()`
 * after the page's own writes. The stamp is the workspace reducer's `botsStamp`, which a run
 * starting or ending moves. A failed read keeps the last rows and names the error; a
 * `memory-not-set` refusal means there are no bots, so the rows empty.
 */
export function useBots(client: DaemonClient, stamp: number): BotsState {
  const [bots, setBots] = useState<BotRow[] | null>(null);
  const [folder, setFolder] = useState<string | null>(null);
  const [error, setError] = useState<DaemonApiError | null>(null);
  const [asked, setAsked] = useState(0);
  // Answers can land out of order; only the newest read's is drawn.
  const latest = useRef(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `stamp` and `asked` are why it runs again.
  useEffect(() => {
    const read = latest.current + 1;
    latest.current = read;
    client.listBots().then(
      (response) => {
        if (latest.current === read) {
          setBots(response.bots);
          setFolder(response.folder);
          setError(null);
        }
      },
      (cause: unknown) => {
        if (latest.current !== read) {
          return;
        }
        const failure = asDaemonApiError(cause);
        setError(failure);
        if (failure.code === "memory-not-set") {
          setBots([]);
          setFolder(null);
        }
      },
    );
  }, [client, stamp, asked]);

  const refresh = useCallback(() => setAsked((count) => count + 1), []);
  // The page opens a created bot's tab at once; the row has to be listed by then, or the next
  // prune would close the tab before the re-read answers.
  const adopt = useCallback(
    (row: BotRow) => {
      setBots((rows) =>
        rows?.some((one) => one.name === row.name)
          ? rows.map((one) => (one.name === row.name ? row : one))
          : [...(rows ?? []), row],
      );
      refresh();
    },
    [refresh],
  );
  return { bots, folder, error, refresh, adopt };
}
