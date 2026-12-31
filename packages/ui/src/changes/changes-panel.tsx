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
import { useEffect, useState } from "react";
import { PaneHandle } from "../layout/pane-handle";
import type { PaneColumn } from "../layout/workspace-columns";
import type { TaskAction, TaskNotice } from "../store/task-notices";
import { useEditors } from "../store/use-editors";
import { TaskNoticeLine } from "../task/task-notice-line";
import { worktreeGone } from "../task/worktree-gone";
import { ActionRow } from "./action-row";
import { PanelBody } from "./changes-body";
import { ChangesHeader } from "./changes-header";
import { commitLine } from "./commit-result";
import { panelView } from "./panel-state";
import { updateLine } from "./update-result";
import { useChanges } from "./use-changes";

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
  /** True when the Changes pane is expanded across the full main canvas. */
  expanded?: boolean;
  onToggleExpand?: () => void;
};

const ASK_SHOWN_MS = 8_000;

/** The right-hand Changes & PR Review drawer: branch diff, mark-viewed progress, and line comments. */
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
  const createPr = async (body: CreatePrRequest): Promise<CreatePrResponse | null> => {
    const response = await onCreatePr(body);
    if (response !== null) {
      changes.refresh();
    }
    return response;
  };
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

  const viewedCount =
    view.kind === "changes"
      ? view.response.files.filter((file) => viewed.has(file.path)).length
      : undefined;

  return (
    <aside className="glass-panel relative flex min-w-0 flex-col overflow-hidden rounded-[22px]">
      {props.column !== undefined && (
        <PaneHandle edge="left" label="Resize Changes" column={props.column} />
      )}
      <ChangesHeader
        task={task}
        response={view.kind === "changes" ? view.response : null}
        cleaned={cleaned}
        loading={changes.state.kind === "loading"}
        viewedCount={viewedCount}
        expanded={props.expanded}
        onToggleExpand={props.onToggleExpand}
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
