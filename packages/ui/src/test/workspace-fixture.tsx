import type { Profile, RepoListRow } from "@agnostic/core";
import type { DaemonClient } from "@agnostic/core/browser";
import type { ReactNode } from "react";
import { type TaskRowActions, TaskRowActionsProvider } from "../sidebar/task-row-actions";

/** One repo, two profiles and a client that answers nothing: what a component test needs to render. */
export const REPO: RepoListRow = {
  id: "r1",
  path: "/repo",
  kind: "git",
  name: "petal",
  addedAt: "2026-09-14T10:00:00.000Z",
  status: "active",
  testCommand: null,
  pathPresent: true,
};

export const PROFILE: Profile = {
  id: "claude-code:opus:native",
  harness: "claude-code",
  model: "opus",
  route: "native",
  billing: "subscription",
  available: true,
  evidence: "binary",
  tier: 1,
};

/** The same profile billed by the token, for the tests that put the budget note in front of it. */
export const KEYED_PROFILE: Profile = {
  ...PROFILE,
  id: "claude-code:opus:openrouter",
  billing: "api-key",
};

export function stubClient(overrides: Partial<DaemonClient> = {}): DaemonClient {
  return {
    listRepos: () => Promise.reject(new Error("unused")),
    registerRepo: () => Promise.reject(new Error("unused")),
    closeRepo: () => Promise.reject(new Error("unused")),
    openRepo: () => Promise.reject(new Error("unused")),
    removeRepo: () => Promise.reject(new Error("unused")),
    listTasks: () => Promise.reject(new Error("unused")),
    listAllTasks: () => Promise.reject(new Error("unused")),
    attachInfo: () => Promise.reject(new Error("unused")),
    listSessions: () => Promise.reject(new Error("unused")),
    adoptTask: () => Promise.reject(new Error("unused")),
    installHooks: () => Promise.reject(new Error("unused")),
    uninstallHooks: () => Promise.reject(new Error("unused")),
    initRepo: () => Promise.reject(new Error("unused")),
    openInfo: () => Promise.reject(new Error("unused")),
    taskOutcome: () => Promise.reject(new Error("unused")),
    startCompare: () => Promise.reject(new Error("unused")),
    catalogRows: () => Promise.reject(new Error("unused")),
    getTask: () => Promise.reject(new Error("unused")),
    profiles: () => Promise.reject(new Error("unused")),
    config: () => Promise.reject(new Error("unused")),
    patchConfig: () => Promise.reject(new Error("unused")),
    listConnections: () => Promise.reject(new Error("unused")),
    addConnection: () => Promise.reject(new Error("unused")),
    listSecrets: () => Promise.reject(new Error("unused")),
    setSecret: () => Promise.reject(new Error("unused")),
    removeSecret: () => Promise.reject(new Error("unused")),
    listClients: () => Promise.reject(new Error("unused")),
    addClient: () => Promise.reject(new Error("unused")),
    revokeClient: () => Promise.reject(new Error("unused")),
    remote: () => Promise.reject(new Error("unused")),
    enableRemote: () => Promise.reject(new Error("unused")),
    disableRemote: () => Promise.reject(new Error("unused")),
    memoryInit: () => Promise.reject(new Error("unused")),
    memoryFiles: () => Promise.reject(new Error("unused")),
    memoryFile: () => Promise.reject(new Error("unused")),
    writeMemoryFile: () => Promise.reject(new Error("unused")),
    moveMemoryFile: () => Promise.reject(new Error("unused")),
    listBots: () => Promise.reject(new Error("unused")),
    addBot: () => Promise.reject(new Error("unused")),
    getBot: () => Promise.reject(new Error("unused")),
    editBot: () => Promise.reject(new Error("unused")),
    removeBot: () => Promise.reject(new Error("unused")),
    runBot: () => Promise.reject(new Error("unused")),
    listSchedules: () => Promise.reject(new Error("unused")),
    addSchedule: () => Promise.reject(new Error("unused")),
    getSchedule: () => Promise.reject(new Error("unused")),
    pauseSchedule: () => Promise.reject(new Error("unused")),
    resumeSchedule: () => Promise.reject(new Error("unused")),
    removeSchedule: () => Promise.reject(new Error("unused")),
    runSchedule: () => Promise.reject(new Error("unused")),
    queue: () => Promise.reject(new Error("unused")),
    runResult: () => Promise.reject(new Error("unused")),
    markRead: () => Promise.reject(new Error("unused")),
    removeConnection: () => Promise.reject(new Error("unused")),
    stopTask: () => Promise.reject(new Error("unused")),
    resumeTask: () => Promise.reject(new Error("unused")),
    handoffTask: () => Promise.reject(new Error("unused")),
    cleanTask: () => Promise.reject(new Error("unused")),
    deleteTask: () => Promise.reject(new Error("unused")),
    writeSpec: () => new Promise(() => undefined),
    usage: () => Promise.reject(new Error("unused")),
    taskUsage: () => Promise.reject(new Error("unused")),
    taskSteps: () => Promise.reject(new Error("unused")),
    sendTaskMessage: () => Promise.reject(new Error("unused")),
    taskChanges: () => Promise.reject(new Error("unused")),
    taskDiff: () => Promise.reject(new Error("unused")),
    createPr: () => Promise.reject(new Error("unused")),
    updateTask: () => Promise.reject(new Error("unused")),
    commitTask: () => Promise.reject(new Error("unused")),
    syncRepo: () => Promise.reject(new Error("unused")),
    health: () => Promise.reject(new Error("unused")),
    catalog: () => Promise.reject(new Error("unused")),
    doctor: () => Promise.reject(new Error("unused")),
    catalogUpdate: () => Promise.reject(new Error("unused")),
    getCompare: () => Promise.reject(new Error("unused")),
    pickCompare: () => Promise.reject(new Error("unused")),
    editors: () => Promise.reject(new Error("unused")),
    openTask: () => Promise.reject(new Error("unused")),
    // Never resolves: these tests care about what is sent, not the reply.
    recommend: () => new Promise(() => undefined),
    runTask: () => new Promise(() => undefined),
    events: () => (async function* () {})(),
    ...overrides,
  };
}

/** The ten handlers a task menu reads, each one a spy, for a component rendered on its own. */
function rowActions(overrides: Partial<TaskRowActions> = {}): TaskRowActions {
  return {
    copy: () => Promise.resolve(),
    openInEditor: () => undefined,
    stop: () => undefined,
    resume: () => undefined,
    handoff: () => undefined,
    createPr: () => undefined,
    archive: () => Promise.resolve({ kind: "archived" }),
    archiveAnyway: () => Promise.resolve(),
    requestDelete: () => undefined,
    justArchived: null,
    warning: null,
    keep: () => undefined,
    ...overrides,
  };
}

/** A component that reads the row actions needs the provider the page mounts around them. */
export function WithRowActions({
  actions,
  children,
}: {
  actions?: Partial<TaskRowActions>;
  children: ReactNode;
}) {
  return <TaskRowActionsProvider value={rowActions(actions)}>{children}</TaskRowActionsProvider>;
}

/** React's controlled-input setter, bypassed so the `input` event carries a real value change. */
export function setValue(el: HTMLTextAreaElement | HTMLInputElement, value: string) {
  const prototype = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(prototype.prototype, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

/** Radix portals a dialog and a select's list to `document.body`, so buttons are found there. */
export function button(label: string): HTMLButtonElement {
  const found = Array.from(document.querySelectorAll("button")).find(
    (one) => one.textContent === label,
  );
  if (found === undefined) {
    throw new Error(`no "${label}" button`);
  }
  return found;
}

/** The button whose label holds `text`: the ones that carry a mark or a count beside the words. */
export function buttonWith(text: string): HTMLButtonElement {
  const found = Array.from(document.querySelectorAll("button")).find((one) =>
    one.textContent?.includes(text),
  );
  if (found === undefined) {
    throw new Error(`no button reading "${text}"`);
  }
  return found;
}
