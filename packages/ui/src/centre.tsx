import type {
  BudgetReport,
  HandoffTaskRequest,
  MachineConfig,
  PickCompareResponse,
  Profile,
  QueueRow,
  RepoListRow,
  Task,
  TaskListRow,
} from "@agnostic/core";
import type { DaemonApiError, DaemonClient } from "@agnostic/core/browser";
import { useMemo, useState } from "react";
import type { BotsState } from "./bots/use-bots";
import { CentreTabs } from "./centre-tabs";
import { CENTRE_MIN_PX } from "./layout/pane-width";
import { CentreNotices } from "./notice/centre-notices";
import type { SchedulesState } from "./schedules/use-schedules";
import type { SettingsSectionId } from "./settings/settings-sections";
import type { NoticeHost, TaskNotices } from "./store/task-notices";
import type { ConnectionState, UsageStamp } from "./store/workspace-state";
import type { ResumeNotice } from "./tabs/resume-notice";
import { tabItems } from "./tabs/tab-items";
import { compareIdOf, projectTabId, type TabsAction, type TabsState } from "./tabs/tabs-state";
import { TaskHeader } from "./task/task-header";
import type { TaskViewMode } from "./task/task-view-toggle";

export type CentreProps = {
  tabs: TabsState;
  dispatchTabs: (action: TabsAction) => void;
  repos: RepoListRow[];
  tasks: Record<string, TaskListRow>;
  queue: QueueRow[];
  loaded: boolean;
  profiles: Profile[];
  token: string;
  client: DaemonClient;
  /** The ceilings from config.yaml; null until usage answers. */
  budget: BudgetReport | null;
  /** How many files the Changes panel found on its last read of the tab in front; null before one. */
  files: number | null;
  /** The bootstrap failure, and only that: every other failure is in `notices`. */
  error: DaemonApiError | null;
  /** Where the page stands with the daemon, which is what the banner watches. */
  connection: ConnectionState;
  /** Opens the feed again: the banner's Retry. */
  onRetry: () => void;
  /** The page's 30 s tick, read by the catalog line. */
  now: number;
  /** config.yaml as the page read it; null until `GET /config` answers. */
  config: MachineConfig | null;
  /** What the last resume had to say, for the tab it belongs to. */
  resumed: ResumeNotice | null;
  /** Keyed by task: the latest failure per task, each drawn where its click was. */
  notices: TaskNotices;
  /** The Changes column's toggle lives in the task header, and its state in the page. */
  changesOpen: boolean;
  onToggleChanges: () => void;
  onResume: (taskId: string, host: NoticeHost) => Promise<void>;
  onStop: (taskId: string) => Promise<unknown>;
  onHandoff: (task: Task, body: HandoffTaskRequest) => Promise<boolean>;
  /** How many usage rows have landed per task, which is what makes a compare's read stale. */
  usageStamp: UsageStamp;
  /** Null when the daemon refused; the notice under the Compare view's header says why. */
  onPick: (compareId: string, taskId: string) => Promise<PickCompareResponse | null>;
  /** The repo a new task starts in: the tab in front's, else the first in the sidebar. */
  defaultRepoId: string | null;
  /** What the New task tab's prompt starts as, from the palette's "Run: <prompt>". */
  seed: { prompt: string; at: number } | null;
  /** The task the New task tab started: the page opens its view. */
  onStarted: (task: Task) => void;
  onAddRepo: () => void;
  onReopenRepo: (repoId: string) => Promise<void>;
  /** The task whose handoff dialog the command palette opened, or null while none is open. */
  handoffFor: string | null;
  onHandoffFor: (taskId: string | null) => void;
  /** Starts a new task with an optional prompt seed. */
  onNewTask: (seedPrompt?: string | null) => void;
  /** The page's `GET /bots` read. */
  bots: BotsState;
  /** A run a bot tab started. */
  onRan: (task: Task) => void;
  /** The page's `GET /schedules` read. */
  schedules: SchedulesState;
  /** Opens the page's Add schedule dialog, with a bot picked or none. */
  onAddSchedule: (bot: string | null) => void;
  /** Opens Settings at a section. */
  onSettings: (section: SettingsSectionId) => void;
};

/** The main frosted Liquid Glass canvas (no top tab bar, no bottom usage strip). */
export function Centre(props: CentreProps) {
  const { tabs, tasks, client } = props;
  const botNames = useMemo(
    () => (props.bots.bots === null ? null : new Set(props.bots.bots.map((bot) => bot.name))),
    [props.bots.bots],
  );
  const items = tabItems(tabs.open, tasks, botNames);
  const compareId = compareIdOf(tabs.active);
  const active = compareId !== null || tabs.active === null ? undefined : tasks[tabs.active];
  const [viewModes, setViewModes] = useState<Record<string, TaskViewMode>>({});
  const setTaskViewMode = (taskId: string, mode: TaskViewMode) => {
    setViewModes((current) => ({ ...current, [taskId]: mode }));
  };

  return (
    <main
      className="glass-panel flex flex-col overflow-hidden rounded-[22px]"
      style={{ minWidth: CENTRE_MIN_PX }}
    >
      {active !== undefined && (
        <TaskHeader
          task={active}
          repo={props.repos.find((repo) => repo.id === active.repoId) ?? null}
          profiles={props.profiles}
          budget={props.budget}
          files={props.files}
          notice={props.notices[active.id] ?? null}
          onStop={() => props.onStop(active.id).then(() => undefined)}
          onResume={() => props.onResume(active.id, "header")}
          changesOpen={props.changesOpen}
          onToggleChanges={props.onToggleChanges}
          client={client}
          onHandoff={(body) => props.onHandoff(active, body)}
          handoffOpen={props.handoffFor === active.id}
          onHandoffOpenChange={(open) => props.onHandoffFor(open ? active.id : null)}
          viewMode={viewModes[active.id] ?? "steps"}
          onViewMode={(mode) => setTaskViewMode(active.id, mode)}
          onOpenProject={(repoId) =>
            props.dispatchTabs({ type: "open", taskId: projectTabId(repoId) })
          }
        />
      )}
      <CentreNotices {...props} />
      <CentreTabs {...props} items={items} viewModes={viewModes} onViewMode={setTaskViewMode} />
    </main>
  );
}
