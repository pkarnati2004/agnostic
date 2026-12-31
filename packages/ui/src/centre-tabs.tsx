import { BotsDirectoryView } from "./bots/bots-directory-view";
import type { CentreProps } from "./centre";
import { CompareView } from "./compare/compare-view";
import { Centred } from "./layout/centred";
import { MemoryTab } from "./memory/memory-tab";
import { ProjectView } from "./project/project-view";
import { QueueView } from "./queue/queue-view";
import { SchedulesTab } from "./schedules/schedules-tab";
import { activeRepos } from "./sidebar/group-tasks";
import { BotTabs } from "./tabs/bot-tabs";
import { compareNotice, siblingsOf, type TabItem } from "./tabs/tab-items";
import {
  BOTS_TAB,
  botTabId,
  compareIdOf,
  MEMORY_TAB,
  NEW_BOT_TAB,
  NEW_TASK_TAB,
  projectIdOf,
  QUEUE_TAB,
  SCHEDULES_TAB,
} from "./tabs/tabs-state";
import { TaskTabs } from "./tabs/task-tabs";
import { NewTaskTab } from "./task/new-task-tab";
import type { TaskViewMode } from "./task/task-view-toggle";

type CentreTabsProps = CentreProps & {
  /** The open views resolved for mounted terminals and bots. */
  items: TabItem[];
  viewModes?: Record<string, TaskViewMode>;
  onViewMode?: (taskId: string, mode: TaskViewMode) => void;
};

/** What sits inside the main frosted glass panel: active view + kept-alive terminals. */
export function CentreTabs(props: CentreTabsProps) {
  const { tabs, tasks, client, items } = props;
  const open = items.filter((item) => item.kind === "task").map((item) => item.task);
  const compareId = compareIdOf(tabs.active);
  return (
    <>
      <ViewInFront {...props} compareId={compareId} />
      <Composer {...props} compareId={compareId} />
      <TaskTabs
        activeId={compareId === null ? tabs.active : null}
        tasks={open}
        token={props.token}
        client={client}
        resumed={props.resumed}
        notices={props.notices}
        onResume={(taskId) => props.onResume(taskId, "overlay")}
        onHandoff={props.onHandoffFor}
        viewModes={props.viewModes}
        onViewMode={props.onViewMode}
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
        dispatchTabs={props.dispatchTabs}
        onRan={props.onRan}
        schedules={props.schedules.schedules ?? []}
        onAddSchedule={props.onAddSchedule}
        onSchedulesChanged={props.schedules.refresh}
      />
      {tabs.open.includes(MEMORY_TAB) && (
        <MemoryTab
          client={client}
          now={props.now}
          active={tabs.active === MEMORY_TAB}
          onSettings={props.onSettings}
        />
      )}
    </>
  );
}

/** Views mounted while active: Compare, Queue, Bots directory, Schedules, and Per-Project workspace. */
function ViewInFront(props: CentreTabsProps & { compareId: string | null }) {
  const { tabs, dispatchTabs, tasks, client, compareId } = props;
  const projectId = projectIdOf(tabs.active);
  const projectRepo =
    projectId === null ? null : (props.repos.find((repo) => repo.id === projectId) ?? null);
  return (
    <>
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
      {tabs.active === QUEUE_TAB && (
        <QueueView
          queue={props.queue}
          tasks={Object.values(tasks)}
          repos={props.repos}
          now={props.now}
          onOpenTask={(taskId) => dispatchTabs({ type: "open", taskId })}
          onNewTask={() => props.onNewTask(null)}
        />
      )}
      {tabs.active === BOTS_TAB && (
        <BotsDirectoryView
          client={client}
          bots={props.bots.bots}
          error={props.bots.error}
          profiles={props.profiles}
          repos={props.repos}
          tasks={tasks}
          now={props.now}
          schedules={props.schedules.schedules ?? []}
          onRefreshBots={props.bots.refresh}
          onRefreshSchedules={props.schedules.refresh}
          onRan={props.onRan}
          onOpenTask={(taskId) => dispatchTabs({ type: "open", taskId })}
          onAddSchedule={props.onAddSchedule}
          onSettings={props.onSettings}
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
      {projectRepo !== null && (
        <ProjectView
          repo={projectRepo}
          tasks={Object.values(tasks)}
          bots={props.bots.bots ?? []}
          now={props.now}
          client={client}
          onOpenTask={(taskId) => dispatchTabs({ type: "open", taskId })}
          onOpenBot={(name) => dispatchTabs({ type: "open", taskId: botTabId(name) })}
          onNewBot={() => dispatchTabs({ type: "open", taskId: NEW_BOT_TAB })}
          onNewTask={(prompt) => props.onNewTask(prompt ?? null)}
          onSettings={props.onSettings}
        />
      )}
    </>
  );
}

/** The Home / New task composer: shown when active or when no view is open yet. */
function Composer(props: CentreTabsProps & { compareId: string | null }) {
  const { tabs, loaded, items, compareId } = props;
  const composing = tabs.active === NEW_TASK_TAB;
  const composerOpen = tabs.open.includes(NEW_TASK_TAB);
  const starter = items.length === 0 && compareId === null && loaded;
  return (
    <>
      {(composerOpen || starter) && (
        <NewTaskTab
          mode={composerOpen && !starter ? "tab" : "empty"}
          active={composing || starter}
          repos={activeRepos(props.repos)}
          defaultRepoId={props.defaultRepoId}
          profiles={props.profiles}
          budget={props.budget}
          seed={props.seed}
          client={props.client}
          onStarted={props.onStarted}
          onAddRepo={props.onAddRepo}
          onReopenRepo={props.onReopenRepo}
          specFirst={props.config?.specFirst ?? false}
          memoryConfigured={Boolean(props.config?.memory.path)}
        />
      )}
      {items.length === 0 && compareId === null && !loaded && (
        <Centred>
          {props.error !== null ? "The workspace did not load." : "Loading the workspace…"}
        </Centred>
      )}
    </>
  );
}
