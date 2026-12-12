import type { MemoryFilesResponse } from "@agnostic/core";
import type { DaemonApiError, DaemonClient } from "@agnostic/core/browser";
import { useCallback, useEffect, useRef, useState } from "react";
import { asDaemonApiError } from "../api/error";

export type MemoryFilesState = {
  /** Null until `GET /memory/files` first answers. */
  files: MemoryFilesResponse | null;
  error: DaemonApiError | null;
  /** Counts the answers that landed; a failed read leaves it where it was. */
  answers: number;
  refresh(): void;
};

/**
 * `GET /memory/files` on mount and on `refresh()`. The Memory tab mounts only while it is in
 * front, so opening the tab is a fresh read. A failed read keeps the last list and names the error.
 */
export function useMemoryFiles(client: DaemonClient): MemoryFilesState {
  const [files, setFiles] = useState<MemoryFilesResponse | null>(null);
  const [error, setError] = useState<DaemonApiError | null>(null);
  const [asked, setAsked] = useState(0);
  const [answers, setAnswers] = useState(0);
  // Answers can land out of order; only the newest read's is drawn.
  const latest = useRef(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `asked` is why it runs again.
  useEffect(() => {
    const read = latest.current + 1;
    latest.current = read;
    client.memoryFiles().then(
      (response) => {
        if (latest.current === read) {
          setFiles(response);
          setAnswers((count) => count + 1);
          setError(null);
        }
      },
      (cause: unknown) => {
        if (latest.current === read) {
          setError(asDaemonApiError(cause));
        }
      },
    );
  }, [client, asked]);

  const refresh = useCallback(() => setAsked((count) => count + 1), []);
  return { files, error, answers, refresh };
}
