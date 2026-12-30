import type {
  AskCommitResponse,
  ChangesResponse,
  CreatePrRequest,
  CreatePrResponse,
  EditorId,
  TaskListRow,
  UpdateTaskResponse,
} from "@agnostic/core";
import type { DaemonClient } from "@agnostic/core/browser";
import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { DiffView } from "../diff/diff-view";
import { PaneHandle } from "../layout/pane-handle";
import type { PaneColumn } from "../layout/workspace-columns";
import type { TaskAction, TaskNotice } from "../store/task-notices";
import { useEditors } from "../store/use-editors";
import { TaskNoticeLine } from "../task/task-notice-line";
import { worktreeGone } from "../task/worktree-gone";
import { ActionRow } from "./action-row";
import { ChangesHeader } from "./changes-header";
import { commitLine } from "./commit-result";
import { FileList } from "./file-list";
import {
  EmptyLine,
  FailedLine,
  FolderLine,
  LoadingLine,
  LoadingPatch,
  MergedLine,
  type PanelView,
  panelView,
} from "./panel-state";
import { updateLine } from "./update-result";
import { type Changes, useChanges } from "./use-changes";

/** What the page keeps of the panel's last read: the palette needs the counts, not the list. */
export type ChangesRead = { taskId: string; uncommitted: number; files: number };

type ChangesPanelProps = {
  task: TaskListRow;
  client: DaemonClient;
  /** This task's latest failure, drawn here when the click that raised it was on this panel. */
  notice: TaskNotice | null;
  onOpen: (editor: EditorId | null) => Promise<void>;
  /** Null when the daemon refused; the dialog keeps itself open and shows the notice. */
  onCreatePr: (body: CreatePrRequest) => Promise<CreatePrResponse | null>;
  /** Null when the daemon refused, which the notice says; otherwise what the agent was asked. */
  onUpdate: () => Promise<UpdateTaskResponse | null>;
  /** Null when the daemon refused; otherwise the prompt the agent was given and how. */
  onAskCommit: () => Promise<AskCommitResponse | null>;
  /** Every read the panel finishes, so the page can offer the same actions from the palette. */
  onLoaded: (response: ChangesResponse) => void;
  /** Closes the column: the same toggle the task header's Changes button calls. */
  onClose: () => void;
  /** The page's column for this pane; absent, no handle is drawn. */
  column?: PaneColumn;
  /** Given when the command palette opened the Create PR dialog rather than its button. */
  prOpen?: boolean;
  onPrOpenChange?: (open: boolean) => void;
};

// Long enough to read the line the ask answered with, short enough not to sit in the way.
const ASK_SHOWN_MS = 8_000;

/** The third column: what the task's branch has changed, and the patch of the file selected in it. */
export function ChangesPanel(props: ChangesPanelProps) {
  const { task, client, notice, onOpen, onCreatePr, onUpdate } = props;
  const changes = useChanges(client, task, props.onLoaded);
  const editors = useEditors(client);
  const [busy, setBusy] = useState<TaskAction | null>(null);
  const [asked, showAsked] = useFading(ASK_SHOWN_MS);
  const [viewed, setViewed] = useState<Set<string>>(() => new Set());
  const view = panelView(changes.state);
  const cleaned = worktreeGone(task);

  useEffect(() => {
    void task.id;
    setViewed(new Set());
  }, [task.id]);

  const toggleViewed = (path: string) => {
    setViewed((current) => {
      const next = new Set(current);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  };

  const commentLine = (location: string, comment: string) => {
    void client.sendTaskMessage(task.id, { text: `Re: ${location} — ${comment}` }).then(
      () => showAsked(`Sent comment on ${location}.`),
      () => showAsked(`Could not send comment on ${location}.`),
    );
  };
  const open = (editor: EditorId | null) => {
    setBusy("open");
    void onOpen(editor).finally(() => setBusy(null));
  };
  // `pushed` and the commit counts move with the push, so the header is read again after one.
  const createPr = async (body: CreatePrRequest): Promise<CreatePrResponse | null> => {
    const response = await onCreatePr(body);
    if (response !== null) {
      changes.refresh();
    }
    return response;
  };
  // The list is not re-read here: the agent works in its own time, and the status it moves to is
  // what makes the read stale.
  const update = () => {
    setBusy("update");
    void onUpdate().then((response) => {
      setBusy(null);
      if (response !== null) {
        showAsked(updateLine(response));
      }
    });
  };
  const askCommit = () => {
    setBusy("commit");
    void props.onAskCommit().then((response) => {
      setBusy(null);
      if (response !== null) {
        showAsked(commitLine(response));
      }
    });
  };

  return (
    <aside className="glass-panel relative flex min-w-0 flex-col overflow-hidden rounded-[18px] border border-border">
      {props.column !== undefined && (
        <PaneHandle edge="left" label="Resize Changes" column={props.column} />
      )}
      <ChangesHeader
        task={task}
        response={view.kind === "changes" ? view.response : null}
        cleaned={cleaned}
        loading={changes.state.kind === "loading"}
        onRefresh={changes.refresh}
        onClose={props.onClose}
      />
      {view.kind === "changes" && (
        <ActionRow
          task={task}
          changes={view.response}
          notice={notice}
          editors={editors}
          busy={busy}
          cleaned={cleaned}
          onOpen={open}
          onCreatePr={createPr}
          onAskCommit={askCommit}
          onUpdate={update}
          prOpen={props.prOpen}
          onPrOpenChange={props.onPrOpenChange}
        />
      )}
      {notice !== null && notice.host === "panel" ? (
        <div className="px-4 py-2">
          <TaskNoticeLine notice={notice} task={task} />
        </div>
      ) : (
        asked !== null && <p className="px-4 py-2 text-muted-foreground text-sm">{asked}</p>
      )}
      <PanelBody
        view={view}
        changes={changes}
        viewed={viewed}
        onToggleViewed={toggleViewed}
        onCommentLine={commentLine}
      />
    </aside>
  );
}

function PanelBody({
  view,
  changes,
  viewed,
  onToggleViewed,
  onCommentLine,
}: {
  view: PanelView;
  changes: Changes;
  viewed: ReadonlySet<string>;
  onToggleViewed: (path: string) => void;
  onCommentLine: (location: string, comment: string) => void;
}) {
  switch (view.kind) {
    case "loading":
      return <LoadingLine />;
    case "folder":
      return <FolderLine error={view.error} />;
    case "failed":
      return <FailedLine error={view.error} />;
    case "changes":
      return (
        <ChangesBody
          response={view.response}
          changes={changes}
          viewed={viewed}
          onToggleViewed={onToggleViewed}
          onCommentLine={onCommentLine}
        />
      );
  }
}

/** A merged branch with a clean worktree lists nothing; the line says why. */
function ChangesBody({
  response,
  changes,
  viewed,
  onToggleViewed,
  onCommentLine,
}: {
  response: ChangesResponse;
  changes: Changes;
  viewed: ReadonlySet<string>;
  onToggleViewed: (path: string) => void;
  onCommentLine: (location: string, comment: string) => void;
}) {
  if (response.files.length === 0) {
    const base = response.base.ref;
    return response.merged ? <MergedLine base={base} /> : <EmptyLine base={base} />;
  }
  const selectedPath = changes.selected;
  const isViewed = selectedPath !== null && viewed.has(selectedPath);
  return (
    <>
      <FileList
        files={response.files}
        selected={selectedPath}
        viewed={viewed}
        onSelect={changes.select}
      />
      {selectedPath !== null && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-border border-b bg-background/40 px-3 py-1.5 text-xs">
          <span className="min-w-0 truncate text-muted-foreground type-mono">{selectedPath}</span>
          <button
            type="button"
            aria-pressed={isViewed}
            onClick={() => onToggleViewed(selectedPath)}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border px-2.5 py-0.5 text-[11px] font-medium text-foreground hover:bg-accent"
          >
            <Check className="size-3" />
            {isViewed ? "Viewed" : "Mark viewed"}
          </button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-auto">
        <Patch changes={changes} onCommentLine={onCommentLine} />
      </div>
    </>
  );
}

function Patch({
  changes,
  onCommentLine,
}: {
  changes: Changes;
  onCommentLine: (location: string, comment: string) => void;
}) {
  const { patch, selected } = changes;
  if (patch === null || patch.path !== selected) {
    return <LoadingPatch />;
  }
  if ("error" in patch) {
    return <FailedLine error={patch.error} />;
  }
  return <DiffView patch={patch.patch} path={patch.path} onCommentLine={onCommentLine} />;
}

/**
 * A line the panel says once and then drops. The state is an object so that showing the same line
 * twice is a new value, which is what starts its timer again.
 */
function useFading(ms: number): [string | null, (line: string) => void] {
  const [shown, setShown] = useState<{ line: string } | null>(null);
  useEffect(() => {
    if (shown === null) {
      return;
    }
    const timer = setTimeout(() => setShown(null), ms);
    return () => clearTimeout(timer);
  }, [shown, ms]);
  return [shown?.line ?? null, (line) => setShown({ line })];
}
