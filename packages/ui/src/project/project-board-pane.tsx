import type { BotRow, MemoryFileResponse, RepoListRow, TaskListRow } from "@agnostic/core";
import type { DaemonApiError, DaemonClient } from "@agnostic/core/browser";
import { Kanban, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { asDaemonApiError } from "../api/error";
import { defaultBoardMarkdown } from "../boards/board-markdown";
import { BoardView } from "../boards/board-view";
import { Button } from "../components/button";
import { MemoryFileView } from "../memory/memory-file-view";
import { FailureNotice } from "../notice/failure-notice";
import type { SettingsSectionId } from "../settings/settings-sections";

type ProjectBoardPaneProps = {
  repo: RepoListRow;
  client: DaemonClient;
  tasks: TaskListRow[];
  bots: BotRow[];
  onOpenTask: (taskId: string) => void;
  onOpenBot: (botName: string) => void;
  onStartTask: (prompt: string) => void;
  onSettings: (section: SettingsSectionId) => void;
};

type BoardState =
  | { kind: "loading" }
  | { kind: "not-set" }
  | { kind: "missing" }
  | { kind: "error"; error: DaemonApiError }
  | { kind: "ready"; file: MemoryFileResponse };

/** Project-scoped Kanban board stored at `projects/<repo>/board.md` in Memory. */
export function ProjectBoardPane(props: ProjectBoardPaneProps) {
  const path = `projects/${props.repo.name}/board.md`;
  const [state, setState] = useState<BoardState>({ kind: "loading" });
  const [saving, setSaving] = useState(false);
  const [rawMode, setRawMode] = useState(false);
  const [writeError, setWriteError] = useState<DaemonApiError | null>(null);

  const load = useCallback(() => {
    setState({ kind: "loading" });
    setWriteError(null);
    props.client.memoryFile(path).then(
      (file) => setState({ kind: "ready", file }),
      (cause: unknown) => {
        const err = asDaemonApiError(cause);
        if (err.code === "memory-not-set") {
          setState({ kind: "not-set" });
        } else if (err.status === 404 || err.code === "not-found") {
          setState({ kind: "missing" });
        } else {
          setState({ kind: "error", error: err });
        }
      },
    );
  }, [props.client, path]);

  useEffect(() => {
    load();
  }, [load]);

  const createBoard = () => {
    setSaving(true);
    setWriteError(null);
    const text = defaultBoardMarkdown(props.repo.name);
    props.client
      .writeMemoryFile({ path, text, modifiedAt: null })
      .then(
        () => load(),
        (cause: unknown) => setWriteError(asDaemonApiError(cause)),
      )
      .finally(() => setSaving(false));
  };

  const saveBoard = (nextText: string) => {
    if (state.kind !== "ready") {
      return;
    }
    setSaving(true);
    setWriteError(null);
    props.client
      .writeMemoryFile({ path, text: nextText, modifiedAt: state.file.modifiedAt })
      .then(
        (res) =>
          setState({
            kind: "ready",
            file: {
              ...state.file,
              text: nextText,
              size: res.file.size,
              modifiedAt: res.file.modifiedAt,
            },
          }),
        (cause: unknown) => setWriteError(asDaemonApiError(cause)),
      )
      .finally(() => setSaving(false));
  };

  if (state.kind === "loading") {
    return <p className="p-6 text-muted-foreground text-sm">Loading board…</p>;
  }
  if (state.kind === "not-set") {
    return (
      <div className="flex flex-col items-start gap-3 p-6 text-sm text-muted-foreground">
        <p>Set up a memory folder first to store project boards as Markdown files.</p>
        <Button size="sm" onClick={() => props.onSettings("memory")}>
          Open Memory settings
        </Button>
      </div>
    );
  }
  if (state.kind === "missing") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <Kanban className="size-8 text-muted-foreground" />
        <h3 className="type-serif font-semibold text-[18px]">No board for {props.repo.name} yet</h3>
        <p className="max-w-md text-muted-foreground text-sm">
          Boards are plain Markdown files saved at <span className="type-mono">{path}</span>. Cards
          can link to coding tasks, bots, and GitHub PRs.
        </p>
        {writeError !== null && <FailureNotice error={writeError} />}
        <Button size="sm" disabled={saving} onClick={createBoard}>
          <Plus />
          Create board for {props.repo.name}
        </Button>
      </div>
    );
  }
  if (state.kind === "error") {
    return <FailureNotice error={state.error} />;
  }
  if (rawMode) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center justify-end border-border border-b px-4 py-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setRawMode(false);
              load();
            }}
          >
            <Kanban />
            Open as Board
          </Button>
        </div>
        <MemoryFileView client={props.client} root="" path={path} onSaved={load} />
      </div>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {writeError !== null && <FailureNotice error={writeError} />}
      <BoardView
        markdown={state.file.text}
        path={path}
        saving={saving}
        tasks={props.tasks}
        bots={props.bots}
        onSave={saveBoard}
        onViewMarkdown={() => setRawMode(true)}
        onOpenTask={props.onOpenTask}
        onOpenBot={props.onOpenBot}
        onStartTask={props.onStartTask}
      />
    </div>
  );
}
