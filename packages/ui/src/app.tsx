import type { ChangesResponse, RepoListRow } from "@agnostic/core";
import { createDaemonClient } from "@agnostic/core/browser";
import { useMemo, useReducer, useState } from "react";
import { browserTokenSources, readToken } from "./auth/token";
import { Centre, Centred } from "./centre";
import { ChangesPanel, type ChangesRead } from "./changes/changes-panel";
import { readPanelOpen, writePanelOpen } from "./changes/panel-open";
import { useChangesActions } from "./changes/use-changes-actions";
import { TooltipProvider } from "./components/tooltip";
import { useWorkspaceColumns } from "./layout/workspace-columns";
import { WorkspacePalette } from "./palette/workspace-palette";
import { useQueue, useReadOnOpen } from "./queue/use-queue";
import { useRepoActions } from "./repo/use-repo-actions";
import { useMachineConfig } from "./settings/use-machine-config";
import { useWorkspaceShortcuts } from "./shortcuts/workspace-shortcuts";
import { defaultRepoId, groupTasks } from "./sidebar/group-tasks";
import { Sidebar } from "./sidebar/sidebar";
import { TaskRowActionsProvider } from "./sidebar/task-row-actions";
import type { NoticeHost } from "./store/task-notices";
import { useDaemonHealth } from "./store/use-daemon-health";
import { useProfiles } from "./store/use-profiles";
import { useWorkspace } from "./store/use-workspace";
import type { AppearanceRoot } from "./styles/appearance-root";
import { type ResumeNotice, resumeNotice } from "./tabs/resume-notice";
import { compareTabId, NEW_TASK_TAB, readTabs, tabsReducer } from "./tabs/tabs-state";
import { useTabsStorage } from "./tabs/use-tabs-storage";
import { useRowActions } from "./task/use-row-actions";
import { useTaskActions } from "./task/use-task-actions";
import { useTick } from "./time/use-tick";
import { Toast } from "./toast/toast";
import { lastResponse } from "./usage/usage-state";
import { useTaskUsage } from "./usage/use-task-usage";
import { useUsage } from "./usage/use-usage";
import { type SettingsAt, WorkspaceDialogs } from "./workspace-dialogs";

const TOOLTIP_DELAY_MS = 400;

// The waiting times on the page are minutes old at worst; a render every half minute keeps them honest.
const TICK_MS = 30_000;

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

function Workspace({ token, root }: { token: string; root: AppearanceRoot }) {
  const client = useMemo(() => createDaemonClient({ token }), [token]);
  const { state, error, notices, act, put, retry } = useWorkspace(client);
  const profiles = useProfiles(client);
  const [collapsed, setCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // What the palette's "Run: <prompt>" seeds the New task tab with; `at` re-seeds a tab already open.
  const [seed, setSeed] = useState<{ prompt: string; at: number } | null>(null);
  const [addRepo, setAddRepo] = useState(false);
  const [settings, setSettings] = useState<SettingsAt>(null);
  // The task whose handoff dialog, and whose Create PR dialog, the palette has opened.
  const [handoffFor, setHandoffFor] = useState<string | null>(null);
  const [prFor, setPrFor] = useState<string | null>(null);
  // Counts the times the palette's Cost row was run; the usage bar reads it and shows itself.
  const [flash, setFlash] = useState(0);
  // The repo the Remove confirmation is about, or null while it is closed.
  const [removing, setRemoving] = useState<RepoListRow | null>(null);
  const repoActions = useRepoActions(client);
  const [changesOpen, setChangesOpen] = useState(() =>
    readPanelOpen(localStorage, window.innerWidth),
  );
  // The last Changes read, kept with the task it was about: the palette needs the count and only
  // the panel fetches it, so a task the panel has not read yet has none.
  const [read, setRead] = useState<ChangesRead | null>(null);
  const [tabs, dispatchTabs] = useReducer(tabsReducer, undefined, () => readTabs(localStorage));
  const groups = useMemo(
    () => groupTasks(state.repos, Object.values(state.tasks)),
    [state.repos, state.tasks],
  );
  const { state: usage, refresh: refreshUsage } = useUsage(client, state.usageStamp.plans);
  const health = useDaemonHealth(client);
  // One clock for the waiting times the sidebar strip and the catalog line read.
  const now = useTick(TICK_MS);
  // The budget rides on the usage body the bar already reads; no dialog asks for it on its own.
  const budget = lastResponse(usage)?.budget ?? null;
  const activeId = tabs.active;
  const taskUsage = useTaskUsage(
    client,
    activeId,
    activeId === null ? 0 : (state.usageStamp.byTask[activeId] ?? 0),
  );
  useTabsStorage(tabs, state, dispatchTabs);
  const queue = useQueue(client, state.queueStamp);
  useReadOnOpen(client, queue.rows, activeId);
  const { config, setConfig } = useMachineConfig(client, root);

  const activeTask = activeId === null ? null : (state.tasks[activeId] ?? null);
  const ownRead = read !== null && read.taskId === activeId ? read : null;
  // The tab in front's repo, or the first in the sidebar: what a new task and the palette's Run,
  // Recommend and Sync rows act on.
  const repo = state.repos.find((row) => row.id === defaultRepoId(state, activeId)) ?? null;
  const showChanges = changesOpen && activeTask !== null;
  const columns = useWorkspaceColumns({ collapsed, changesShown: showChanges });
  // The sidebar's New task and the tab strip's "+" are the same click with no prompt behind it, so
  // they leave whatever is typed in the tab alone; the palette's Run row replaces it.
  const openNewTask = (prompt: string | null) => {
    if (prompt !== null) {
      setSeed({ prompt, at: Date.now() });
    }
    dispatchTabs({ type: "open", taskId: NEW_TASK_TAB });
  };
  const toggleChanges = () => {
    writePanelOpen(localStorage, !changesOpen);
    setChangesOpen(!changesOpen);
  };
  const { openInEditor, createPr, update, askCommit } = useChangesActions(act);
  const { handoff, started, pick, stop } = useTaskActions(act, put, dispatchTabs);
  // The palette's own gates, on the keyboard: a handoff needs a worktree, Changes needs a task.
  useWorkspaceShortcuts({
    handoff: () => {
      if (activeTask?.worktreePresent === true) {
        setHandoffFor(activeTask.id);
      }
    },
    toggleSidebar: () => setCollapsed(!collapsed),
    toggleChanges: () => {
      if (activeTask !== null) {
        toggleChanges();
      }
    },
    nextTab: () => dispatchTabs({ type: "next" }),
  });
  const [resumed, setResumed] = useState<ResumeNotice | null>(null);
  // What was said is the response's, not the row's, so the tab hears it from the call that resumed.
  const resume = async (taskId: string, host: NoticeHost): Promise<void> => {
    await act({ taskId, action: "resume", host }, async (api) => {
      const response = await api.resumeTask(taskId);
      setResumed({ taskId, notice: resumeNotice(response) });
      return response.task;
    });
  };
  // The pull request is opened in the Changes column, so asking for one opens the column first.
  const askForPr = (taskId: string) => {
    writePanelOpen(localStorage, true);
    setChangesOpen(true);
    setPrFor(taskId);
  };
  const rows = useRowActions({
    client,
    tasks: state.tasks,
    act,
    resume,
    stop: (taskId) => void stop(taskId),
    openInEditor: (taskId) => void openInEditor(taskId, null),
    handoff: (taskId) => {
      dispatchTabs({ type: "open", taskId });
      setHandoffFor(taskId);
    },
    createPr: askForPr,
  });

  return (
    <div className="grid h-full" style={{ gridTemplateColumns: columns.template }}>
      <TaskRowActionsProvider value={rows.actions}>
        <Sidebar
          column={columns.sidebar}
          groups={groups}
          queue={queue.rows}
          repos={state.repos}
          selectedId={tabs.active}
          collapsed={collapsed}
          onSelect={(taskId) => dispatchTabs({ type: "open", taskId })}
          onOpenCompare={(compareId) =>
            dispatchTabs({ type: "open", taskId: compareTabId(compareId) })
          }
          onNewTask={() => openNewTask(null)}
          onSearch={() => setPaletteOpen(true)}
          onAddRepo={() => setAddRepo(true)}
          onCloseRepo={repoActions.close}
          onReopenRepo={repoActions.reopen}
          onRemoveRepo={(repoId) =>
            setRemoving(state.repos.find((repo) => repo.id === repoId) ?? null)
          }
          repoNotices={repoActions.notices}
          daemon={{ version: health?.version ?? null, connection: state.connection }}
          now={now}
          onToggle={() => setCollapsed(!collapsed)}
          onSettings={() => setSettings("appearance")}
        />
        <WorkspaceDialogs
          client={client}
          state={state}
          profiles={profiles}
          onConfig={setConfig}
          rows={rows}
          repoActions={repoActions}
          root={root}
          health={health}
          addRepo={addRepo}
          onAddRepoChange={setAddRepo}
          removing={removing}
          onRemovingChange={(open) => setRemoving(open ? removing : null)}
          settings={settings}
          onSettingsChange={setSettings}
        />
        <Centre
          tabs={tabs}
          dispatchTabs={dispatchTabs}
          config={config}
          repos={state.repos}
          tasks={state.tasks}
          loaded={state.loaded}
          profiles={profiles}
          token={token}
          client={client}
          usage={usage}
          budget={budget}
          taskUsage={taskUsage}
          refreshUsage={refreshUsage}
          files={ownRead?.files ?? null}
          error={error}
          connection={state.connection}
          onRetry={retry}
          now={now}
          notices={notices}
          resumed={resumed}
          onResume={resume}
          onStop={stop}
          changesOpen={changesOpen}
          onToggleChanges={toggleChanges}
          onHandoff={handoff}
          handoffFor={handoffFor}
          onHandoffFor={setHandoffFor}
          flash={flash}
          usageStamp={state.usageStamp}
          onPick={pick}
          onNewTask={() => openNewTask(null)}
          defaultRepoId={repo?.id ?? null}
          seed={seed}
          onStarted={started}
          onAddRepo={() => setAddRepo(true)}
          onReopenRepo={repoActions.reopen}
        />
        {showChanges && activeTask !== null && (
          <ChangesPanel
            column={columns.changes}
            task={activeTask}
            client={client}
            notice={notices[activeTask.id] ?? null}
            onOpen={(editor) => openInEditor(activeTask.id, editor)}
            onCreatePr={(body) => createPr(activeTask.id, body)}
            onUpdate={() => update(activeTask.id)}
            onAskCommit={() => askCommit(activeTask.id)}
            onClose={toggleChanges}
            onLoaded={(response: ChangesResponse) =>
              setRead({
                taskId: response.task.id,
                uncommitted: response.uncommitted,
                files: response.files.length,
              })
            }
            prOpen={prFor === activeTask.id}
            onPrOpenChange={(open) => setPrFor(open ? activeTask.id : null)}
          />
        )}
        <WorkspacePalette
          client={client}
          open={paletteOpen}
          onOpenChange={setPaletteOpen}
          context={{ activeTask, repo, uncommitted: ownRead?.uncommitted ?? null }}
          onStarted={started}
          handlers={{
            newTask: (prefill) => openNewTask(prefill?.prompt ?? null),
            stop: (taskId) => void stop(taskId),
            resume: (taskId) => void resume(taskId, "header"),
            handoff: setHandoffFor,
            openInEditor: (taskId) => void openInEditor(taskId, null),
            createPr: askForPr,
            archive: (taskId) => void rows.actions.archive(taskId, "header"),
            delete: rows.actions.requestDelete,
            update: (taskId) => void update(taskId),
            commit: (taskId) => void askCommit(taskId),
            showCost: () => setFlash((count) => count + 1),
            addRepo: () => setAddRepo(true),
            settings: () => setSettings("appearance"),
            // The sidebar draws the failure under the repo's heading; a rejection here has no reader.
            sync: (repoId) => void repoActions.sync(repoId).catch(() => undefined),
          }}
        />
        <Toast toast={rows.toast} onDismiss={rows.dismissToast} />
      </TaskRowActionsProvider>
    </div>
  );
}
