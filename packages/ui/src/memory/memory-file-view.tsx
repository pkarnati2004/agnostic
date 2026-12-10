import type { MemoryFileResponse } from "@agnostic/core";
import type { DaemonApiError, DaemonClient } from "@agnostic/core/browser";
import { useEffect, useState } from "react";
import { asDaemonApiError } from "../api/error";
import { FailureNotice } from "../notice/failure-notice";
import { CopyButton } from "../settings/copy-button";

type MemoryFileViewProps = {
  client: DaemonClient;
  /** The folder's absolute path, which the copy button joins to the file's. */
  root: string;
  /** Relative to `root`, as the list sends it. */
  path: string;
};

type Read = { answer: MemoryFileResponse | null; error: DaemonApiError | null };

/** One file's text as the file reads, read once per path; read-only. */
export function MemoryFileView({ client, root, path }: MemoryFileViewProps) {
  const [read, setRead] = useState<Read>({ answer: null, error: null });
  useEffect(() => {
    // A click on the next file before this answer lands must not draw this one's text under it.
    let current = true;
    setRead({ answer: null, error: null });
    client.memoryFile(path).then(
      (answer) => {
        if (current) {
          setRead({ answer, error: null });
        }
      },
      (cause: unknown) => {
        if (current) {
          setRead({ answer: null, error: asDaemonApiError(cause) });
        }
      },
    );
    return () => {
      current = false;
    };
  }, [client, path]);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-border border-b px-4 py-2.5">
        <h3 className="min-w-0 truncate text-[13px] type-mono">{path}</h3>
        <CopyButton text={`${root}/${path}`} label="Copy the full path" />
      </div>
      {read.error !== null && <FailureNotice error={read.error} />}
      {read.answer !== null && (
        <section
          data-file={read.answer.path}
          aria-label={read.answer.path}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a long file scrolls; focus lets a keyboard scroll it.
          tabIndex={0}
          // Markdown drawn as the file reads: no renderer ships.
          className="min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap break-words px-4 py-4 text-[13px] leading-relaxed"
        >
          {read.answer.text}
        </section>
      )}
    </div>
  );
}
