import type { TaskRowActions } from "../sidebar/task-row-actions";
import { botTabId, MEMORY_TAB, NEW_BOT_TAB, SCHEDULES_TAB } from "../tabs/tabs-state";
import type { SettingsAt } from "../workspace-dialogs";
import type { PaletteHandlers } from "./palette-commands";

type PaletteDeps = {
  /** The task menu's handlers: the palette's task rows make the same calls. */
  rows: TaskRowActions;
  newTask: (prompt: string | null) => void;
  /** Opens the handoff dialog of a task, without moving its tab to the front. */
  handoff: (taskId: string) => void;
  /** The Changes column's calls, which the Update and Commit rows make too. */
  changes: {
    update: (taskId: string) => Promise<unknown>;
    askCommit: (taskId: string) => Promise<unknown>;
  };
  showCost: () => void;
  addRepo: () => void;
  settings: (at: SettingsAt) => void;
  sync: (repoId: string) => Promise<void>;
  /** Opens a tab, or brings it to the front: the bot, New bot, Schedules and Memory rows. */
  open: (tabId: string) => void;
};

/** Every palette row's click, as the page wires the button that row stands for. */
export function usePaletteHandlers(deps: PaletteDeps): Omit<PaletteHandlers, "recommend"> {
  const { rows, open } = deps;
  return {
    newTask: (prefill) => deps.newTask(prefill?.prompt ?? null),
    stop: rows.stop,
    resume: rows.resume,
    handoff: deps.handoff,
    openInEditor: rows.openInEditor,
    createPr: rows.createPr,
    archive: (taskId) => void rows.archive(taskId, "header"),
    delete: rows.requestDelete,
    update: (taskId) => void deps.changes.update(taskId),
    commit: (taskId) => void deps.changes.askCommit(taskId),
    showCost: deps.showCost,
    addRepo: deps.addRepo,
    settings: () => deps.settings("appearance"),
    // The sidebar draws the failure under the repo's heading; a rejection here has no reader.
    sync: (repoId) => void deps.sync(repoId).catch(() => undefined),
    newBot: () => open(NEW_BOT_TAB),
    openBot: (name) => open(botTabId(name)),
    schedules: () => open(SCHEDULES_TAB),
    memory: () => open(MEMORY_TAB),
    connections: () => deps.settings("connections"),
  };
}
