import { createDaemonClient } from "@agnostic/core/browser";
import { useMemo, useState } from "react";
import { useBots } from "./bots/use-bots";
import { useChangesActions } from "./changes/use-changes-actions";
import { useChangesColumn } from "./changes/use-changes-column";
import { useWorkspaceColumns } from "./layout/workspace-columns";
import { useRepoActions } from "./repo/use-repo-actions";
import { useSchedules } from "./schedules/use-schedules";
import { useMachineConfig } from "./settings/use-machine-config";
import { useWorkspaceShortcuts } from "./shortcuts/workspace-shortcuts";
import { defaultRepoId } from "./sidebar/group-tasks";
import { useDaemonHealth } from "./store/use-daemon-health";
import { useProfiles } from "./store/use-profiles";
import { useWorkspace } from "./store/use-workspace";
import type { AppearanceRoot } from "./styles/appearance-root";
import { useComposer } from "./tabs/use-composer";
import { useRowActions } from "./task/use-row-actions";
import { useTaskActions } from "./task/use-task-actions";
import { useTick } from "./time/use-tick";
import { useDialogState } from "./workspace-dialogs";

// The waiting times on the page are minutes old at worst; a render every half minute keeps them honest.
const TICK_MS = 30_000;

/** Every read and every piece of state the workspace's columns and dialogs share. */
export function useWorkspacePage(token: string, root: AppearanceRoot) {
  const client = useMemo(() => createDaemonClient({ token }), [token]);
  const workspace = useWorkspace(client);
  const { state } = workspace;
  const profiles = useProfiles(client);
  const [collapsed, setCollapsed] = useState(false);
  const dialogs = useDialogState();
  const repoActions = useRepoActions(client);
  const health = useDaemonHealth(client);
  // One clock for the waiting times the sidebar strip and the catalog line read.
  const now = useTick(TICK_MS);
  const bots = useBots(client, state.botsStamp);
  const composer = useComposer(state, bots.bots);
  const activeId = composer.tabs.active;
  const changes = useChangesColumn(activeId);
  const schedules = useSchedules(client, state.scheduleStamp);
  const { config, setConfig } = useMachineConfig(client, root);
  const activeTask = activeId === null ? null : (state.tasks[activeId] ?? null);
  // The tab in front's repo, or the first in the sidebar: what a new task and the palette's Run,
  // Recommend and Sync rows act on.
  const repo = state.repos.find((row) => row.id === defaultRepoId(state, activeId)) ?? null;
  const showChanges = changes.open && activeTask !== null;
  const columns = useWorkspaceColumns({ collapsed, changesShown: showChanges });
  return {
    client,
    workspace,
    profiles,
    collapsed,
    toggleSidebar: () => setCollapsed(!collapsed),
    dialogs,
    repoActions,
    health,
    now,
    bots,
    composer,
    changes,
    schedules,
    config,
    setConfig,
    activeTask,
    repo,
    showChanges,
    columns,
  };
}

export type WorkspacePage = ReturnType<typeof useWorkspacePage>;

/** What a click on a row, a key or a menu does: the calls the sidebar, palette and centre share. */
export function usePageActions(page: WorkspacePage) {
  const { client, workspace, dialogs, composer, changes, activeTask } = page;
  const edits = useChangesActions(workspace.act);
  const taskActions = useTaskActions(workspace.act, workspace.put, composer.dispatchTabs);
  const open = (taskId: string) => composer.dispatchTabs({ type: "open", taskId });
  // The palette's own gates, on the keyboard: a handoff needs a worktree, Changes needs a task.
  useWorkspaceShortcuts({
    handoff: () => {
      if (activeTask?.worktreePresent === true) {
        dialogs.setHandoffFor(activeTask.id);
      }
    },
    toggleSidebar: page.toggleSidebar,
    toggleChanges: () => {
      if (activeTask !== null) {
        changes.toggle();
      }
    },
    nextTab: () => composer.dispatchTabs({ type: "next" }),
  });
  const rows = useRowActions({
    client,
    tasks: workspace.state.tasks,
    act: workspace.act,
    resume: taskActions.resume,
    stop: (taskId) => void taskActions.stop(taskId),
    openInEditor: (taskId) => void edits.openInEditor(taskId, null),
    handoff: (taskId) => {
      open(taskId);
      dialogs.setHandoffFor(taskId);
    },
    createPr: changes.askForPr,
  });
  return { edits, taskActions, open, rows };
}

export type PageActions = ReturnType<typeof usePageActions>;
