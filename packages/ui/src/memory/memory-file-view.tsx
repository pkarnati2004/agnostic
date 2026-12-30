import type { MemoryFileResponse, MemoryFolder } from "@agnostic/core";
import type { DaemonApiError, DaemonClient } from "@agnostic/core/browser";
import { Kanban } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { asDaemonApiError } from "../api/error";
import { isBoardPath } from "../boards/board-markdown";
import { BoardView } from "../boards/board-view";
import { Button } from "../components/button";
import { FailureNotice } from "../notice/failure-notice";
import { CopyButton } from "../settings/copy-button";

type MemoryFileViewProps = {
  client: DaemonClient;
  /** The folder's absolute path, which the copy button joins to the file's. */
  root: string;
  /** Relative to `root`, as the list sends it. */
  path: string;
  /** Increments on list Refresh: re-reads when clean, warns while dirty. */
  reload?: number;
  onSaved?: () => void;
  onMoved?: (nextPath: string) => void;
};

type Read = { answer: MemoryFileResponse | null; error: DaemonApiError | null };

const MOVE_TARGETS: { folder: MemoryFolder; label: string }[] = [
  { folder: "inbox", label: "inbox/" },
  { folder: "projects", label: "projects/" },
  { folder: "bots", label: "bots/" },
  { folder: "skills", label: "skills/" },
  { folder: "root", label: "root" },
];

/** Plain-text Markdown editor and folder mover for one memory file. No delete control. */
export function MemoryFileView({
  client,
  root,
  path,
  reload = 0,
  onSaved,
  onMoved,
}: MemoryFileViewProps) {
  const [read, setRead] = useState<Read>({ answer: null, error: null });
  const [draft, setDraft] = useState("");
  const [writeError, setWriteError] = useState<DaemonApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [staleList, setStaleList] = useState(false);
  const [boardMode, setBoardMode] = useState(false);
  const dirty = read.answer !== null && draft !== read.answer.text;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const lastPathRef = useRef(path);

  useEffect(() => {
    const switched = lastPathRef.current !== path;
    lastPathRef.current = path;
    if (switched) {
      setBoardMode(false);
    }
    if (!switched && reload > 0 && dirtyRef.current) {
      setStaleList(true);
      return;
    }
    let current = true;
    setRead({ answer: null, error: null });
    setWriteError(null);
    setStaleList(false);
    client.memoryFile(path).then(
      (answer) => {
        if (current) {
          setRead({ answer, error: null });
          setDraft(answer.text);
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
  }, [client, path, reload]);

  async function saveText(nextText: string) {
    if (read.answer === null || busy) {
      return;
    }
    setBusy(true);
    setWriteError(null);
    try {
      const saved = await client.writeMemoryFile({
        path,
        text: nextText,
        modifiedAt: read.answer.modifiedAt,
      });
      setDraft(nextText);
      setRead({
        answer: {
          ...read.answer,
          text: nextText,
          size: saved.file.size,
          modifiedAt: saved.file.modifiedAt,
        },
        error: null,
      });
      setStaleList(false);
      onSaved?.();
    } catch (cause: unknown) {
      setWriteError(asDaemonApiError(cause));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!dirty) {
      return;
    }
    await saveText(draft);
  }

  function revert() {
    if (read.answer === null || busy) {
      return;
    }
    setDraft(read.answer.text);
    setWriteError(null);
    setStaleList(false);
  }

  async function moveTo(folder: MemoryFolder) {
    if (busy || folder === folderOfPath(path)) {
      return;
    }
    const base = path.split("/").pop() ?? path;
    const to = folder === "root" ? base : `${folder}/${base}`;
    setBusy(true);
    setWriteError(null);
    try {
      const moved = await client.moveMemoryFile({ from: path, to });
      onMoved?.(moved.file.path);
    } catch (cause: unknown) {
      setWriteError(asDaemonApiError(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-border border-b px-4 py-2.5">
        <h3 className="min-w-0 flex-1 truncate text-[13px] type-mono">{path}</h3>
        <CopyButton text={`${root}/${path}`} label="Copy the full path" />
        {read.answer !== null && (
          <>
            {isBoardPath(path) && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => setBoardMode(!boardMode)}
              >
                <Kanban />
                {boardMode ? "Markdown" : "Open as Board"}
              </Button>
            )}
            <label className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
              <span>Move to</span>
              <select
                aria-label="Move to"
                disabled={busy || dirty}
                value={folderOfPath(path)}
                onChange={(event) => void moveTo(event.target.value as MemoryFolder)}
                className="rounded border border-border bg-background px-2 py-1 text-[12px] text-foreground"
              >
                {MOVE_TARGETS.map((item) => (
                  <option key={item.folder} value={item.folder}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <Button size="sm" variant="ghost" disabled={!dirty || busy} onClick={revert}>
              Revert
            </Button>
            <Button size="sm" disabled={!dirty || busy} onClick={() => void save()}>
              Save
            </Button>
          </>
        )}
      </div>
      {staleList && (
        <p className="border-border border-b px-4 py-2 text-[12px] text-muted-foreground">
          The list was refreshed. Save or revert to read the file again.
        </p>
      )}
      {read.error !== null && <FailureNotice error={read.error} />}
      {writeError !== null && <FailureNotice error={writeError} />}
      {read.answer !== null && boardMode && isBoardPath(path) ? (
        <BoardView
          markdown={draft}
          path={path}
          saving={busy}
          onSave={(next) => void saveText(next)}
          onViewMarkdown={() => setBoardMode(false)}
        />
      ) : (
        read.answer !== null && (
          <textarea
            data-file={read.answer.path}
            aria-label={read.answer.path}
            value={draft}
            disabled={busy}
            onChange={(event) => setDraft(event.target.value)}
            className="min-h-0 flex-1 resize-none overflow-y-auto whitespace-pre-wrap break-words bg-transparent px-4 py-4 text-[13px] leading-relaxed focus:outline-none"
          />
        )
      )}
    </div>
  );
}

function folderOfPath(path: string): MemoryFolder {
  const [first, ...rest] = path.split("/");
  if (
    rest.length > 0 &&
    (first === "inbox" || first === "projects" || first === "bots" || first === "skills")
  ) {
    return first;
  }
  return "root";
}
