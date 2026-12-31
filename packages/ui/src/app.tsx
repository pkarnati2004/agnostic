import { useMemo } from "react";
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
import { useTaskUsage } from "./usage/use-task-usage";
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
  // The fragment is read once, on the first render of the page it arrived with.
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

type ColumnProps = { page: WorkspacePage; actions: PageActions };

function Workspace({ token, root }: { token: string; root: AppearanceRoot }) {
  const page = useWorkspacePage(token, root);
  const actions = usePageActions(page);
  const { client, workspace, dialogs, activeTask } = page;
  const { state } = workspace;
  const { rows } = actions;
  return (
    <div
      className="glass-shell grid h-full gap-3 p-3"
      style={{ gridTemplateColumns: page.columns.template }}
    >
      <TaskRowActionsProvider value={rows.actions}>
        <WorkspaceSidebar page={page} actions={actions} />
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
        <WorkspaceCentre page={page} actions={actions} token={token} />
        {page.showChanges && activeTask !== null && (
          <ChangesColumn
            column={page.columns.changes}
            task={activeTask}
            client={client}
            notices={workspace.notices}
            changes={page.changes}
            edits={actions.edits}
          />
        )}
        <Palette page={page} actions={actions} />
        <Toast toast={rows.toast} onDismiss={rows.dismissToast} />
      </TaskRowActionsProvider>
    </div>
  );
}

/** The sidebar, with the reads only it draws: the repo groups and the Needs you queue. */
function WorkspaceSidebar({ page, actions }: ColumnProps) {
  const { client, workspace, dialogs, composer, repoActions } = page;
  const { state } = workspace;
  const { open } = actions;
  const groups = useMemo(
    () => groupTasks(state.repos, Object.values(state.tasks)),
    [state.repos, state.tasks],
  );
  const queue = useQueue(client, state.queueStamp);
  useReadOnOpen(client, queue.rows, composer.tabs.active);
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
      now={page.now}
      onToggle={page.toggleSidebar}
      onSettings={dialogs.setSettings}
      bots={page.bots.bots}
      botsError={page.bots.error}
      schedules={page.schedules.schedules ?? []}
    />
  );
}

/** The centre, with the reads only it draws: the usage bar's and the tab in front's spend. */
function WorkspaceCentre({ page, actions, token }: ColumnProps & { token: string }) {
  const { client, workspace, dialogs, composer, changes } = page;
  const { state } = workspace;
  const { tabs } = composer;
  const { state: usage, refresh: refreshUsage } = useUsage(client, state.usageStamp.plans);
  const activeId = tabs.active;
  const taskUsage = useTaskUsage(
    client,
    activeId,
    activeId === null ? 0 : (state.usageStamp.byTask[activeId] ?? 0),
  );
  const task = actions.taskActions;
  return (
    <Centre
      tabs={tabs}
      dispatchTabs={composer.dispatchTabs}
      config={page.config}
      repos={state.repos}
      tasks={state.tasks}
      loaded={state.loaded}
      profiles={page.profiles}
      token={token}
      client={client}
      usage={usage}
      // The budget rides on the usage body the bar already reads; no dialog asks for it on its own.
      budget={lastResponse(usage)?.budget ?? null}
      taskUsage={taskUsage}
      refreshUsage={refreshUsage}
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
      flash={dialogs.flash}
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

/** The command palette, wired to the same calls as the buttons its rows stand for. */
function Palette({ page, actions }: ColumnProps) {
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
  // A bot whose file does not parse has no form to open, so the palette leaves it out.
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
