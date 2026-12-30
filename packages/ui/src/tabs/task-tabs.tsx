import type { TaskListRow } from "@agnostic/core";
import type { DaemonClient } from "@agnostic/core/browser";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";
import { RunView } from "../run/run-view";
import { isUnattendedRun } from "../run/unattended-run";
import type { TaskNotices } from "../store/task-notices";
import { TaskThreadView } from "../task/task-thread-view";
import type { TaskViewMode } from "../task/task-view-toggle";
import { useTaskSteps } from "../task/use-task-steps";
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
  /** Optional explicit view mode per task; unset defaults to Chat/Steps when supported. */
  viewModes?: Record<string, TaskViewMode>;
  onViewMode?: (taskId: string, mode: TaskViewMode) => void;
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
          <InteractiveTaskTab
            key={task.id}
            task={task}
            token={token}
            client={client}
            active={task.id === activeId}
            resumeNotice={resumed?.taskId === task.id ? resumed.notice : null}
            failure={notices[task.id] ?? null}
            onResume={() => onResume(task.id)}
            onHandoff={() => props.onHandoff(task.id)}
            explicitMode={props.viewModes?.[task.id]}
            onViewMode={(mode) => props.onViewMode?.(task.id, mode)}
          />
        ),
      )}
    </>
  );
}

type InteractiveProps = {
  task: TaskListRow;
  token: string;
  client: DaemonClient;
  active: boolean;
  resumeNotice: string | null;
  failure: TaskNotices[string] | null;
  onResume: () => Promise<void>;
  onHandoff: () => void;
  explicitMode?: TaskViewMode;
  onViewMode: (mode: TaskViewMode) => void;
};

function InteractiveTaskTab(props: InteractiveProps) {
  const { task, active, explicitMode } = props;
  const steps = useTaskSteps(props.client, task, active);
  const supported = steps.state.kind === "ready" && steps.state.data.supported;
  const effectiveMode: TaskViewMode = explicitMode ?? (supported ? "steps" : "terminal");
  const showSteps = active && effectiveMode === "steps" && steps.state.kind === "ready";
  const showTerminal = active && !showSteps;
  const promptText = steps.state.kind === "ready" ? steps.state.data.prompt : task.title;

  return (
    <>
      {showTerminal && <BriefStrip prompt={promptText} />}
      <TerminalView
        task={task}
        token={props.token}
        client={props.client}
        active={showTerminal}
        resumeNotice={props.resumeNotice}
        failure={props.failure}
        onResume={props.onResume}
        onHandoff={props.onHandoff}
      />
      {showSteps && steps.state.kind === "ready" && (
        <TaskThreadView
          task={task}
          data={steps.state.data}
          client={props.client}
          onRefresh={steps.refresh}
          onOpenTerminal={() => props.onViewMode("terminal")}
        />
      )}
    </>
  );
}

/** Collapsible frosted brief bar shown above the live terminal so the user keeps task context. */
function BriefStrip({ prompt }: { prompt: string }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="shrink-0 border-border border-b bg-background/40 px-4 py-1.5 backdrop-blur-sm">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        className="flex w-full items-center gap-1.5 text-left text-muted-foreground text-xs hover:text-foreground"
      >
        {expanded ? (
          <ChevronDown className="size-3 shrink-0" />
        ) : (
          <ChevronRight className="size-3 shrink-0" />
        )}
        <span className="shrink-0 font-medium text-foreground">Brief</span>
        {!expanded && <span className="min-w-0 flex-1 truncate">{prompt}</span>}
      </button>
      {expanded && (
        <p className="mt-1.5 whitespace-pre-wrap pl-4.5 text-[12.5px] leading-relaxed text-foreground">
          {prompt}
        </p>
      )}
    </div>
  );
}
