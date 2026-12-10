import type { TaskListRow } from "@agnostic/core";
import type { DaemonClient } from "@agnostic/core/browser";
import { RunView } from "../run/run-view";
import { isUnattendedRun } from "../run/unattended-run";
import type { TaskNotices } from "../store/task-notices";
import { TerminalView } from "../terminal/terminal-view";
import type { ResumeNotice } from "./resume-notice";

type TaskTabsProps = {
  /** The tab in front, or null while a tab that is not a terminal is: the Compare view. */
  activeId: string | null;
  /** Every open tab's task, in tab order. */
  tasks: TaskListRow[];
  token: string;
  client: DaemonClient;
  /** The last resume's answer, for whichever tab it was; only that tab shows it. */
  resumed: ResumeNotice | null;
  /** Keyed by task: every tab is mounted, so each one draws only its own failure. */
  notices: TaskNotices;
  onResume: (taskId: string) => Promise<void>;
  /** The overlay's Hand off: the page opens the header's dialog for that task. */
  onHandoff: (taskId: string) => void;
};

/**
 * Every open tab stays mounted: a hidden one keeps its scrollback and its tmux client. A bot run
 * with no terminal draws its run view instead, until a resume gives it a session.
 */
export function TaskTabs(props: TaskTabsProps) {
  const { activeId, tasks, token, client, resumed, notices, onResume } = props;
  if (tasks.length === 0) {
    return null;
  }
  return (
    <>
      {tasks.map((task) =>
        isUnattendedRun(task) ? (
          <RunView
            key={task.id}
            task={task}
            client={client}
            active={task.id === activeId}
            failure={notices[task.id] ?? null}
            onResume={() => onResume(task.id)}
          />
        ) : (
          <TerminalView
            key={task.id}
            task={task}
            token={token}
            client={client}
            active={task.id === activeId}
            resumeNotice={resumed?.taskId === task.id ? resumed.notice : null}
            failure={notices[task.id] ?? null}
            onResume={() => onResume(task.id)}
            onHandoff={() => props.onHandoff(task.id)}
          />
        ),
      )}
    </>
  );
}
