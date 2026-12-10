import type { HealthResponse, MachineConfig, Profile, RepoListRow } from "@agnostic/core";
import type { DaemonClient } from "@agnostic/core/browser";
import { useRef, useState } from "react";
import type { BotsState } from "./bots/use-bots";
import { AddRepoDialog } from "./repo/add-repo-dialog";
import { RemoveRepoDialog } from "./repo/remove-repo-dialog";
import type { RepoActions } from "./repo/use-repo-actions";
import { AddScheduleDialog } from "./schedules/add-schedule-dialog";
import type { SchedulesState } from "./schedules/use-schedules";
import { SettingsDialog } from "./settings/settings-dialog";
import type { SettingsSectionId } from "./settings/settings-sections";
import type { WorkspaceState } from "./store/workspace-state";
import type { AppearanceRoot } from "./styles/appearance-root";
import { DeleteTaskDialog } from "./task/delete-task-dialog";
import type { RowActionsState } from "./task/use-row-actions";

type WorkspaceDialogsProps = {
  client: DaemonClient;
  /** The repo list the Delete confirmation names the task's repo from, and the daemon's state. */
  state: WorkspaceState;
  rows: RowActionsState;
  repoActions: RepoActions;
  root: AppearanceRoot;
  health: HealthResponse | null;
  /** The page's profile list, which the Settings dialog's Agents section draws read-only. */
  profiles: Profile[];
  /** Every config answer the dialog gets, so the page's own copy follows a change. */
  onConfig: (config: MachineConfig) => void;
  addRepo: boolean;
  onAddRepoChange: (open: boolean) => void;
  /** The repo the Remove confirmation is about, or null while it is closed. */
  removing: RepoListRow | null;
  onRemovingChange: (open: boolean) => void;
  settings: SettingsAt;
  onSettingsChange: (settings: SettingsAt) => void;
  /** The page's `GET /bots` read: Connections names the bots that use each connection. */
  bots: BotsState;
  scheduling: ScheduleAt;
  onSchedulingChange: (at: ScheduleAt) => void;
  /** Read again once the Add schedule dialog writes a row. */
  schedules: SchedulesState;
};

/** The section the Settings dialog is open at, or null while it is closed. */
export type SettingsAt = SettingsSectionId | null;

/** The bot the Add schedule dialog was opened for (null: any), or null while it is closed. */
export type ScheduleAt = { preset: string | null } | null;

/** Which of the page's dialogs are open, and what each is open at. */
export function useDialogState() {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [addRepo, setAddRepo] = useState(false);
  const [settings, setSettings] = useState<SettingsAt>(null);
  const [scheduling, setScheduling] = useState<ScheduleAt>(null);
  // The task whose handoff dialog the palette has opened.
  const [handoffFor, setHandoffFor] = useState<string | null>(null);
  // Counts the times the palette's Cost row was run; the usage bar reads it and shows itself.
  const [flash, setFlash] = useState(0);
  // The repo the Remove confirmation is about, or null while it is closed.
  const [removing, setRemoving] = useState<RepoListRow | null>(null);
  return {
    paletteOpen,
    setPaletteOpen,
    addRepo,
    setAddRepo,
    settings,
    setSettings,
    scheduling,
    setScheduling,
    handoffFor,
    setHandoffFor,
    flash,
    showCost: () => setFlash((count) => count + 1),
    removing,
    setRemoving,
  };
}

/** Every dialog the page owns, in one place, so `app.tsx` holds the state and not the markup. */
export function WorkspaceDialogs(props: WorkspaceDialogsProps) {
  const { rows, state } = props;
  // The folder the bots were last read from; undefined until the dialog's first config answer.
  const memoryPath = useRef<string | null | undefined>(undefined);
  // A memory folder set here is where the bots are read from, so a new one reads the list again.
  const onConfig = (config: MachineConfig) => {
    props.onConfig(config);
    const path = config.memory.path;
    if (memoryPath.current !== undefined && memoryPath.current !== path) {
      props.bots.refresh();
    }
    memoryPath.current = path;
  };
  return (
    <>
      <AddRepoDialog
        open={props.addRepo}
        onOpenChange={props.onAddRepoChange}
        client={props.client}
        onReopen={props.repoActions.reopen}
      />
      <RemoveRepoDialog
        repo={props.removing}
        onOpenChange={props.onRemovingChange}
        onRemove={props.repoActions.remove}
      />
      <DeleteTaskDialog
        task={rows.deleting}
        repo={state.repos.find((repo) => repo.id === rows.deleting?.repoId) ?? null}
        client={props.client}
        onOpenChange={rows.closeDelete}
        onDelete={rows.onDelete}
      />
      <SettingsDialog
        open={props.settings !== null}
        onOpenChange={(open) => !open && props.onSettingsChange(null)}
        section={props.settings}
        client={props.client}
        root={props.root}
        health={props.health}
        connection={state.connection}
        profiles={props.profiles}
        repos={state.repos}
        onConfig={onConfig}
        bots={props.bots.bots}
        botsError={props.bots.error}
        onBotsChanged={props.bots.refresh}
      />
      <AddScheduleDialog
        open={props.scheduling !== null}
        onOpenChange={(open) => !open && props.onSchedulingChange(null)}
        client={props.client}
        bots={props.bots.bots}
        repos={state.repos}
        preset={props.scheduling?.preset ?? null}
        onAdded={props.schedules.refresh}
      />
    </>
  );
}
