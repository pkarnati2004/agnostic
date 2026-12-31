import type { ChangesResponse, TaskListRow } from "@agnostic/core";
import type { DaemonClient } from "@agnostic/core/browser";
import type { PaneColumn } from "../layout/workspace-columns";
import type { TaskNotices } from "../store/task-notices";
import { ChangesPanel } from "./changes-panel";
import type { useChangesActions } from "./use-changes-actions";
import type { ChangesColumnState } from "./use-changes-column";

type ChangesColumnProps = {
  column?: PaneColumn;
  task: TaskListRow;
  client: DaemonClient;
  notices: TaskNotices;
  changes: ChangesColumnState;
  edits: ReturnType<typeof useChangesActions>;
  expanded?: boolean;
  onToggleExpand?: () => void;
};

/** The Changes column for the task in front, which records each read for the header and palette. */
export function ChangesColumn({
  column,
  task,
  client,
  notices,
  changes,
  edits,
  expanded,
  onToggleExpand,
}: ChangesColumnProps) {
  return (
    <ChangesPanel
      column={column}
      task={task}
      client={client}
      notice={notices[task.id] ?? null}
      expanded={expanded}
      onToggleExpand={onToggleExpand}
      onOpen={(editor) => edits.openInEditor(task.id, editor)}
      onCreatePr={(body) => edits.createPr(task.id, body)}
      onUpdate={() => edits.update(task.id)}
      onAskCommit={() => edits.askCommit(task.id)}
      onClose={changes.toggle}
      onLoaded={(response: ChangesResponse) =>
        changes.setRead({
          taskId: response.task.id,
          uncommitted: response.uncommitted,
          files: response.files.length,
        })
      }
      prOpen={changes.prFor === task.id}
      onPrOpenChange={(open) => changes.setPrFor(open ? task.id : null)}
    />
  );
}
