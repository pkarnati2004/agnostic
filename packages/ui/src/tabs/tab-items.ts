import type { TaskListRow } from "@agnostic/core";
import type { TaskNotice, TaskNotices } from "../store/task-notices";
import {
  botNameOf,
  compareIdOf,
  MEMORY_TAB,
  NEW_BOT_TAB,
  NEW_TASK_TAB,
  projectIdOf,
  SCHEDULES_TAB,
} from "./tabs-state";

/**
 * What a tab stands for: a task's terminal, a compare's columns (ADR 036 Q7), the composer, a bot,
 * a focused project workspace, or one of the single tabs for a new bot, schedules and memory.
 */
export type TabItem =
  | { kind: "task"; id: string; task: TaskListRow }
  | { kind: "compare"; id: string; title: string; agents: number }
  | { kind: "new"; id: typeof NEW_TASK_TAB }
  | { kind: "bot"; id: string; name: string }
  | { kind: "new-bot"; id: typeof NEW_BOT_TAB }
  | { kind: "schedules"; id: typeof SCHEDULES_TAB }
  | { kind: "memory"; id: typeof MEMORY_TAB }
  | { kind: "project"; id: string; repoId: string };

/**
 * The open tabs in order, each one resolved to what it draws; an id with nothing behind it is
 * dropped until the next prune closes it. `bots` is null until `GET /bots` first answers, and every
 * bot tab is drawn until then.
 */
export function tabItems(
  open: string[],
  tasks: Record<string, TaskListRow>,
  bots: ReadonlySet<string> | null,
): TabItem[] {
  const items: TabItem[] = [];
  for (const id of open) {
    const item = itemFor(id, tasks, bots);
    if (item !== null) {
      items.push(item);
    }
  }
  return items;
}

function itemFor(
  id: string,
  tasks: Record<string, TaskListRow>,
  bots: ReadonlySet<string> | null,
): TabItem | null {
  switch (id) {
    case NEW_TASK_TAB:
      return { kind: "new", id };
    case NEW_BOT_TAB:
      return { kind: "new-bot", id };
    case SCHEDULES_TAB:
      return { kind: "schedules", id };
    case MEMORY_TAB:
      return { kind: "memory", id };
  }
  const name = botNameOf(id);
  if (name !== null) {
    return bots === null || bots.has(name) ? { kind: "bot", id, name } : null;
  }
  const projectRepoId = projectIdOf(id);
  if (projectRepoId !== null) {
    return { kind: "project", id, repoId: projectRepoId };
  }
  const compareId = compareIdOf(id);
  if (compareId === null) {
    const task = tasks[id];
    return task === undefined ? null : { kind: "task", id, task };
  }
  const siblings = siblingsOf(tasks, compareId);
  const first = siblings[0];
  return first === undefined
    ? null
    : { kind: "compare", id, title: first.title, agents: siblings.length };
}

/** The group's tasks, oldest first, which is the order the profiles were given in. */
export function siblingsOf(tasks: Record<string, TaskListRow>, compareId: string): TaskListRow[] {
  return Object.values(tasks)
    .filter((task) => task.compareId === compareId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** A pick fails against one sibling, and the Compare view is where the click was. */
export function compareNotice(
  notices: TaskNotices,
  tasks: Record<string, TaskListRow>,
  compareId: string,
): TaskNotice | null {
  const own: TaskNotice[] = [];
  for (const task of siblingsOf(tasks, compareId)) {
    const notice = notices[task.id];
    if (notice !== undefined && notice.host === "compare") {
      own.push(notice);
    }
  }
  // The newest, because an older failure is no longer what the daemon said about this group.
  return own.sort((a, b) => b.at - a.at)[0] ?? null;
}
