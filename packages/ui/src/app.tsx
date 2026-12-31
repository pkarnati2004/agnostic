import type { UsageResponse } from "@agnostic/core";
import { useMemo, useState } from "react";
import { browserTokenSources, readToken } from "./auth/token";
import { Centre } from "./centre";
import { ChangesColumn } from "./changes/changes-column";
import { TooltipProvider } from "./components/tooltip";
import { Centred } from "./layout/centred";
import { usePaletteHandlers } from "./palette/use-palette-handlers";
import { WorkspacePalette } from "./palette/workspace-palette";
import { useQueue, useReadOnOpen } from "./queue/use-queue";
import { groupTasks } from "./sidebar/group-tasks";
import { Sidebar } from "./sidebar/sidebar";
import { TaskRowActionsProvider } from "./sidebar/task-row-actions";
import type { AppearanceRoot } from "./styles/appearance-root";
import { compareTabId } from "./tabs/tabs-state";
import { Toast } from "./toast/toast";
import { lastResponse } from "./usage/usage-state";
import { useUsage } from "./usage/use-usage";
import { WorkspaceDialogs } from "./workspace-dialogs";
import {
  type PageActions,
  usePageActions,
  useWorkspacePage,
  type WorkspacePage,
} from "./workspace-page";

const TOOLTIP_DELAY_MS = 400;

export function App({ root }: { root: AppearanceRoot }) {
  const token = useMemo(() => readToken(browserTokenSources()), []);
  if (token === null) {
    return <Centred>Open the workspace with `agn ui`.</Centred>;
  }
  return (
    <TooltipProvider delayDuration={TOOLTIP_DELAY_MS}>
      <Workspace token={token} root={root} />
    </TooltipProvider>
  );
}

type ColumnProps = {
  page: WorkspacePage;
  actions: PageActions;
  usage: UsageResponse | null;
  queue: ReturnType<typeof useQueue>;
};

function Workspace({ token, root }: { token: string; root: AppearanceRoot }) {
  const page = useWorkspacePage(token, root);
  const actions = usePageActions(page);
  const { client, workspace, dialogs, activeTask } = page;
  const { state } = workspace;
  const { rows } = actions;
  const { state: usageState } = useUsage(client, state.usageStamp.plans);
  const usage = lastResponse(usageState);
  const queue = useQueue(client, state.queueStamp);
  useReadOnOpen(client, queue.rows, page.composer.tabs.active);

  const [changesExpanded, setChangesExpanded] = useState(false);
  const showChanges = page.showChanges && activeTask !== null;
  const expanded = showChanges && changesExpanded;
  const template = expanded
    ? `${page.collapsed ? "52px" : `${page.columns.sidebar.width}px`} minmax(0, 1fr)`
    : page.columns.template;

  return (
    <div className="glass-shell grid h-full gap-3 p-3" style={{ gridTemplateColumns: template }}>
      <TaskRowActionsProvider value={rows.actions}>
        <WorkspaceSidebar page={page} actions={actions} usage={usage} queue={queue} />
        <WorkspaceDialogs
          client={client}
          state={state}
          profiles={page.profiles}
          onConfig={page.setConfig}
          rows={rows}
          repoActions={page.repoActions}
          root={root}
          health={page.health}
          addRepo={dialogs.addRepo}
          onAddRepoChange={dialogs.setAddRepo}
          removing={dialogs.removing}
          onRemovingChange={(open) => dialogs.setRemoving(open ? dialogs.removing : null)}
          settings={dialogs.settings}
          onSettingsChange={dialogs.setSettings}
          bots={page.bots}
          scheduling={dialogs.scheduling}
          onSchedulingChange={dialogs.setScheduling}
          schedules={page.schedules}
        />
        {!expanded && (
          <WorkspaceCentre
            page={page}
            actions={actions}
            usage={usage}
            queue={queue}
            token={token}
          />
        )}
        {showChanges && (
          <ChangesColumn
            column={expanded ? undefined : page.columns.changes}
            task={activeTask}
            client={client}
            notices={workspace.notices}
            changes={page.changes}
            edits={actions.edits}
            expanded={expanded}
            onToggleExpand={() => setChangesExpanded(!changesExpanded)}
          />
        )}
        <Palette page={page} actions={actions} />
        <Toast toast={rows.toast} onDismiss={rows.dismissToast} />
      </TaskRowActionsProvider>
    </div>
  );
}

/** The 2-zone Liquid Glass rail with floating Machine & Usage footer card. */
function WorkspaceSidebar({ page, actions, usage, queue }: ColumnProps) {
  const { workspace, dialogs, composer, repoActions } = page;
  const { state } = workspace;
  const { open } = actions;
  const groups = useMemo(
    () => groupTasks(state.repos, Object.values(state.tasks)),
    [state.repos, state.tasks],
  );
  return (
    <Sidebar
      column={page.columns.sidebar}
      groups={groups}
      queue={queue.rows}
      repos={state.repos}
      selectedId={composer.tabs.active}
      collapsed={page.collapsed}
      onSelect={open}
      onOpenCompare={(compareId) => open(compareTabId(compareId))}
      onNewTask={() => composer.openNewTask(null)}
      onSearch={() => dialogs.setPaletteOpen(true)}
      onAddRepo={() => dialogs.setAddRepo(true)}
      onCloseRepo={repoActions.close}
      onReopenRepo={repoActions.reopen}
      onRemoveRepo={(repoId) =>
        dialogs.setRemoving(state.repos.find((repo) => repo.id === repoId) ?? null)
      }
      repoNotices={repoActions.notices}
      daemon={{ version: page.health?.version ?? null, connection: state.connection }}
      usage={usage}
      now={page.now}
      onToggle={page.toggleSidebar}
      onSettings={dialogs.setSettings}
      bots={page.bots.bots}
      botsError={page.bots.error}
      schedules={page.schedules.schedules ?? []}
    />
  );
}

/** The main frosted glass canvas (no top tab bar, no bottom usage strip). */
function WorkspaceCentre({ page, actions, usage, queue, token }: ColumnProps & { token: string }) {
  const { client, workspace, dialogs, composer, changes } = page;
  const { state } = workspace;
  const { tabs } = composer;
  const task = actions.taskActions;
  return (
    <Centre
      tabs={tabs}
      dispatchTabs={composer.dispatchTabs}
      config={page.config}
      repos={state.repos}
      tasks={state.tasks}
      queue={queue.rows}
      loaded={state.loaded}
      profiles={page.profiles}
      token={token}
      client={client}
      budget={usage?.budget ?? null}
      files={changes.ownRead?.files ?? null}
      error={workspace.error}
      connection={state.connection}
      onRetry={workspace.retry}
      now={page.now}
      notices={workspace.notices}
      resumed={task.resumed}
      onResume={task.resume}
      onStop={task.stop}
      changesOpen={changes.open}
      onToggleChanges={changes.toggle}
      onHandoff={task.handoff}
      handoffFor={dialogs.handoffFor}
      onHandoffFor={dialogs.setHandoffFor}
      usageStamp={state.usageStamp}
      onPick={task.pick}
      onNewTask={(prompt) => composer.openNewTask(prompt ?? null)}
      defaultRepoId={page.repo?.id ?? null}
      seed={composer.seed}
      onStarted={task.started}
      onAddRepo={() => dialogs.setAddRepo(true)}
      onReopenRepo={page.repoActions.reopen}
      bots={page.bots}
      onRan={task.ran}
      schedules={page.schedules}
      onAddSchedule={(preset) => dialogs.setScheduling({ preset })}
      onSettings={dialogs.setSettings}
    />
  );
}

function Palette({ page, actions }: { page: WorkspacePage; actions: PageActions }) {
  const { dialogs, composer } = page;
  const handlers = usePaletteHandlers({
    rows: actions.rows.actions,
    newTask: composer.openNewTask,
    handoff: dialogs.setHandoffFor,
    changes: actions.edits,
    showCost: dialogs.showCost,
    addRepo: () => dialogs.setAddRepo(true),
    settings: dialogs.setSettings,
    sync: page.repoActions.sync,
    open: actions.open,
  });
  const openable =
    page.bots.bots?.filter((bot) => bot.problem === null).map((bot) => bot.name) ?? [];
  const context = {
    activeTask: page.activeTask,
    repo: page.repo,
    uncommitted: page.changes.ownRead?.uncommitted ?? null,
    bots: openable,
  };
  return (
    <WorkspacePalette
      client={page.client}
      open={dialogs.paletteOpen}
      onOpenChange={dialogs.setPaletteOpen}
      context={context}
      onStarted={actions.taskActions.started}
      handlers={handlers}
    />
  );
}
