import type {
  BudgetReport,
  HandoffTaskRequest,
  MachineConfig,
  PickCompareResponse,
  Profile,
  RepoListRow,
  Task,
  TaskListRow,
  TaskUsageResponse,
} from "@agnostic/core";
import type { DaemonApiError, DaemonClient } from "@agnostic/core/browser";
import { DEFAULT_CATALOG_STALE_DAYS } from "@agnostic/core/browser";
import { useEffect, useMemo, useState } from "react";
import type { BotsState } from "./bots/use-bots";
import { CompareView } from "./compare/compare-view";
import { CENTRE_MIN_PX } from "./layout/pane-width";
import { MemoryTab } from "./memory/memory-tab";
import { Notice } from "./notice";
import { CatalogNotice } from "./notice/catalog-notice";
import { DaemonBanner } from "./notice/daemon-banner";
import { SchedulesTab } from "./schedules/schedules-tab";
import type { SchedulesState } from "./schedules/use-schedules";
import type { SettingsSectionId } from "./settings/settings-sections";
import { activeRepos } from "./sidebar/group-tasks";
import type { NoticeHost, TaskNotices } from "./store/task-notices";
import type { ConnectionState, UsageStamp } from "./store/workspace-state";
import { BotTabs } from "./tabs/bot-tabs";
import type { ResumeNotice } from "./tabs/resume-notice";
import { compareNotice, siblingsOf, tabItems } from "./tabs/tab-items";
import { TabStrip } from "./tabs/tab-strip";
import {
  compareIdOf,
  MEMORY_TAB,
  NEW_TASK_TAB,
  SCHEDULES_TAB,
  type TabsAction,
  type TabsState,
} from "./tabs/tabs-state";
import { TaskTabs } from "./tabs/task-tabs";
import { NewTaskTab } from "./task/new-task-tab";
import { TaskHeader } from "./task/task-header";
import { UsageBar } from "./usage/usage-bar";
import type { UsageState } from "./usage/usage-state";

type CentreProps = {
  tabs: TabsState;
  dispatchTabs: (action: TabsAction) => void;
  repos: RepoListRow[];
  tasks: Record<string, TaskListRow>;
  loaded: boolean;
  profiles: Profile[];
  token: string;
  client: DaemonClient;
  usage: UsageState;
  /** The ceilings from config.yaml, read with the usage the bar draws; null until one arrives. */
  budget: BudgetReport | null;
  /** What the tab in front has spent; the page holds the hook that reads it. */
  taskUsage: TaskUsageResponse | null;
  /** Re-reads `GET /usage` at once: the usage bar asks for it after it writes a plan. */
  refreshUsage: () => void;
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
  /** config.yaml as the page read it; null until `GET /config` answers. The catalog notice reads
   * its stale window and the New task tab its spec toggle's starting value. */
  config: MachineConfig | null;
  /** What the last resume had to say, for the tab it belongs to; the rest of the page ignores it. */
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
  /** Counts the times the page was asked for the cost; each one brings the usage bar into view. */
  flash: number;
  /** The repo a new task starts in: the tab in front's, else the first in the sidebar. */
  defaultRepoId: string | null;
  /** What the New task tab's prompt starts as, from the palette's "Run: <prompt>". */
  seed: { prompt: string; at: number } | null;
  /** The task the New task tab started: the page opens its tab and closes the composer's. */
  onStarted: (task: Task) => void;
  onAddRepo: () => void;
  onReopenRepo: (repoId: string) => Promise<void>;
  /** The task whose handoff dialog the command palette opened, or null while none is open. */
  handoffFor: string | null;
  onHandoffFor: (taskId: string | null) => void;
  /** The "+" at the end of the tab strip, which is the same New task the sidebar offers. */
  onNewTask: () => void;
  /** The page's `GET /bots` read: which bot tabs draw, and the writes that re-read it. */
  bots: BotsState;
  /** A run a bot tab started: unlike `onStarted`, the composer's tab stays where it is. */
  onRan: (task: Task) => void;
  /** The page's `GET /schedules` read, which the Schedules tab and the bot tabs draw. */
  schedules: SchedulesState;
  /** Opens the page's Add schedule dialog, with a bot picked or none. */
  onAddSchedule: (bot: string | null) => void;
  /** Opens Settings at a section: the Memory tab's empty state opens it at Memory. */
  onSettings: (section: SettingsSectionId) => void;
};

/** The tab strip, the header for the tab in front, and every open terminal under them. */
export function Centre(props: CentreProps) {
  const { tabs, dispatchTabs, tasks, loaded, client, token } = props;
  const botNames = useMemo(
    () => (props.bots.bots === null ? null : new Set(props.bots.bots.map((bot) => bot.name))),
    [props.bots.bots],
  );
  const items = tabItems(tabs.open, tasks, botNames);
  const open = items.filter((item) => item.kind === "task").map((item) => item.task);
  const compareId = compareIdOf(tabs.active);
  const composing = tabs.active === NEW_TASK_TAB;
  const composerOpen = tabs.open.includes(NEW_TASK_TAB);
  // With no tab in front the centre is the composer too, under the design's first-run heading.
  const starter = items.length === 0 && compareId === null && loaded;
  // The Compare view is in front, so no terminal is: every one of them stays mounted and hidden.
  const active = compareId !== null || tabs.active === null ? undefined : tasks[tabs.active];
  const repoNames = new Map(props.repos.map((repo) => [repo.id, repo.name]));
  const dropped = useDropped(props.connection);

  return (
    <main className="flex flex-col overflow-hidden" style={{ minWidth: CENTRE_MIN_PX }}>
      {/* With no repo yet there is nothing to start a task in, so the strip stays away entirely. */}
      {(items.length > 0 || activeRepos(props.repos).length > 0) && (
        <TabStrip
          tabs={items}
          activeId={tabs.active}
          repoNames={repoNames}
          onActivate={(taskId) => dispatchTabs({ type: "activate", taskId })}
          onClose={(taskId) => dispatchTabs({ type: "close", taskId })}
          onNewTask={props.onNewTask}
        />
      )}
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
        />
      )}
      <DaemonBanner
        shown={props.error?.code === "daemon-unreachable" || dropped}
        onRetry={props.onRetry}
      />
      {/* The one failure with no task to sit on: the page never loaded. A daemon that did not
          answer is the banner's line, not a second one saying the same thing. */}
      <Notice error={props.error?.code === "daemon-unreachable" ? null : props.error} />
      <CatalogNotice
        client={client}
        now={props.now}
        staleDays={props.config?.catalogStaleDays ?? DEFAULT_CATALOG_STALE_DAYS}
      />
      {compareId !== null && (
        <CompareView
          compareId={compareId}
          siblings={siblingsOf(tasks, compareId)}
          client={client}
          notice={compareNotice(props.notices, tasks, compareId)}
          usageStamp={props.usageStamp}
          onOpenTask={(taskId) => dispatchTabs({ type: "open", taskId })}
          onPick={props.onPick}
        />
      )}
      {tabs.active === SCHEDULES_TAB && (
        <SchedulesTab
          client={client}
          schedules={props.schedules.schedules}
          error={props.schedules.error}
          tasks={tasks}
          onOpenTask={(taskId) => dispatchTabs({ type: "open", taskId })}
          onChanged={props.schedules.refresh}
          onStarted={props.onRan}
          onAddSchedule={() => props.onAddSchedule(null)}
        />
      )}
      {tabs.active === MEMORY_TAB && (
        <MemoryTab client={client} now={props.now} onSettings={props.onSettings} />
      )}
      {/* The draft outlives a tab switch, so the composer stays mounted and hidden like a terminal. */}
      {(composerOpen || starter) && (
        <NewTaskTab
          mode={composerOpen ? "tab" : "empty"}
          active={composing || starter}
          repos={activeRepos(props.repos)}
          defaultRepoId={props.defaultRepoId}
          profiles={props.profiles}
          budget={props.budget}
          seed={props.seed}
          client={client}
          onStarted={props.onStarted}
          onAddRepo={props.onAddRepo}
          onReopenRepo={props.onReopenRepo}
          specFirst={props.config?.specFirst ?? false}
        />
      )}
      {items.length === 0 && compareId === null && !loaded && (
        <Centred>
          {props.error !== null ? "The workspace did not load." : "Loading the workspace…"}
        </Centred>
      )}
      <TaskTabs
        activeId={compareId === null ? tabs.active : null}
        tasks={open}
        token={token}
        client={client}
        resumed={props.resumed}
        notices={props.notices}
        onResume={(taskId) => props.onResume(taskId, "overlay")}
        onHandoff={props.onHandoffFor}
      />
      <BotTabs
        items={items}
        activeId={tabs.active}
        client={client}
        bots={props.bots}
        profiles={props.profiles}
        repos={props.repos}
        tasks={tasks}
        now={props.now}
        dispatchTabs={dispatchTabs}
        onRan={props.onRan}
        schedules={props.schedules.schedules ?? []}
        onAddSchedule={props.onAddSchedule}
        onSchedulesChanged={props.schedules.refresh}
      />
      <UsageBar
        state={props.usage}
        flash={props.flash}
        taskUsage={props.taskUsage}
        showTask={active !== undefined}
        client={client}
        refresh={props.refreshUsage}
      />
    </main>
  );
}

// Long enough for `agn daemon restart` to come back inside the feed's own retry, so a restart the
// user asked for shows nothing (handoff pick 1).
const BANNER_DELAY_MS = 3_000;

/** Whether the feed has been off for long enough to be worth saying so. */
function useDropped(connection: ConnectionState): boolean {
  const [dropped, setDropped] = useState(false);
  useEffect(() => {
    if (connection !== "reconnecting") {
      setDropped(false);
      return;
    }
    const timer = setTimeout(() => setDropped(true), BANNER_DELAY_MS);
    return () => clearTimeout(timer);
  }, [connection]);
  return dropped;
}

export function Centred({ children }: { children: string }) {
  return (
    <div className="flex flex-1 items-center justify-center p-6 text-muted-foreground text-sm">
      {children}
    </div>
  );
}
