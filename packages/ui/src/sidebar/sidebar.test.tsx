// @vitest-environment happy-dom

import type { Event, RepoListRow, TaskListRow } from "@agnostic/core";
import { DaemonApiError } from "@agnostic/core/browser";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../components/tooltip";
import type { PaneColumn } from "../layout/workspace-columns";
import type { RepoNotices } from "../repo/repo-notices";
import { EMPTY_WORKSPACE, type WorkspaceState, workspaceReducer } from "../store/workspace-state";
import { click, find, render } from "../test/render";
import { WithRowActions } from "../test/workspace-fixture";
import { groupTasks } from "./group-tasks";
import { Sidebar } from "./sidebar";

const DAEMON = { version: "1.2.0", connection: "live" } as const;
const NOW = Date.parse("2026-09-14T10:04:00.000Z");

const PETAL: RepoListRow = {
  id: "r1",
  name: "petal",
  path: "/tmp/petal",
  kind: "git",
  addedAt: "2026-09-01T00:00:00.000Z",
  status: "active",
  testCommand: null,
  pathPresent: true,
};

const KATHA: RepoListRow = { ...PETAL, id: "r2", name: "katha", path: "/tmp/katha" };

const ASKING: TaskListRow = {
  id: "task1",
  repoId: "r1",
  title: "Fix the parser",
  prompt: "fix the parser",
  profileId: "claude-code:sonnet-4.5:native",
  worktreePath: "/tmp/petal-wt",
  branch: "agn/fix-the-parser",
  status: "waiting",
  origin: "agn",
  baseCommit: null,
  compareId: null,
  bot: null,
  startedBy: null,
  createdAt: "2026-09-14T09:00:00.000Z",
  updatedAt: "2026-09-14T10:00:00.000Z",
  worktreePresent: true,
};

function loaded(): WorkspaceState {
  return workspaceReducer(EMPTY_WORKSPACE, {
    type: "loaded",
    repos: [PETAL, KATHA],
    tasks: [ASKING],
    cursor: 12,
  });
}

function statusEvent(id: number, status: "active" | "archived"): Event {
  return {
    id,
    ts: "2026-09-14T10:05:00.000Z",
    taskId: undefined,
    kind: "repo.updated",
    payload: { repo: { ...PETAL, status } },
  } as Event;
}

const COLUMN: PaneColumn = { width: 240, min: 200, max: 400, set: vi.fn(), reset: vi.fn() };

type Handlers = {
  collapsed?: boolean;
  column?: PaneColumn;
  onAddRepo?: () => void;
  onCloseRepo?: (repoId: string) => Promise<void>;
  onReopenRepo?: (repoId: string) => Promise<void>;
  onRemoveRepo?: (repoId: string) => void;
  repoNotices?: RepoNotices;
};

function sidebar(state: WorkspaceState, handlers: Handlers = {}) {
  const groups = groupTasks(state.repos, Object.values(state.tasks));
  return (
    <TooltipProvider>
      <WithRowActions>
        <Sidebar
          groups={groups}
          queue={[]}
          repos={state.repos}
          selectedId={null}
          collapsed={handlers.collapsed ?? false}
          column={handlers.column}
          onSearch={vi.fn()}
          daemon={DAEMON}
          now={NOW}
          onSelect={vi.fn()}
          onOpenCompare={vi.fn()}
          onNewTask={vi.fn()}
          onAddRepo={handlers.onAddRepo ?? vi.fn()}
          onCloseRepo={handlers.onCloseRepo ?? (() => Promise.resolve())}
          onReopenRepo={handlers.onReopenRepo ?? (() => Promise.resolve())}
          onRemoveRepo={handlers.onRemoveRepo ?? vi.fn()}
          repoNotices={handlers.repoNotices ?? {}}
          onToggle={vi.fn()}
          onSettings={vi.fn()}
          bots={[]}
          botsError={null}
          schedules={[]}
        />
      </WithRowActions>
    </TooltipProvider>
  );
}

function labelled(container: HTMLElement, label: string): HTMLButtonElement {
  return find<HTMLButtonElement>(container, `button[aria-label="${label}"]`);
}

function buttonSaying(container: HTMLElement, text: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find((button) =>
    button.textContent?.includes(text),
  );
  if (found === undefined) {
    throw new Error(`no button containing "${text}"`);
  }
  return found;
}

describe("2-zone Liquid Glass sidebar", () => {
  it("renders Workspace nav and active Projects, moving closed repos into Closed", () => {
    const first = loaded();
    const page = render(sidebar(first));
    expect(page.container.textContent).toContain("Workspace");
    expect(page.container.textContent).toContain("Home");
    expect(page.container.textContent).toContain("Queue");
    expect(page.container.textContent).toContain("Bots");
    expect(page.container.textContent).toContain("petal");
    expect(page.container.textContent).toContain("katha");

    const closed = workspaceReducer(first, { type: "event", event: statusEvent(13, "archived") });
    page.update(sidebar(closed));
    expect(buttonSaying(page.container, "Closed").textContent).toBe("Closed1");
    expect(page.container.querySelector('button[aria-label="Close petal"]')).toBeNull();

    const reopened = workspaceReducer(closed, { type: "event", event: statusEvent(14, "active") });
    page.update(sidebar(reopened));
    expect(page.container.querySelector('button[aria-label="Close petal"]')).not.toBeNull();
    page.unmount();
  });

  it("offers Add a repo, Close, and Remove for missing folders, plus repo error notices", async () => {
    const onAddRepo = vi.fn();
    let release = () => {};
    const onCloseRepo = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const onRemoveRepo = vi.fn();
    const repoNotices: RepoNotices = {
      [PETAL.id]: {
        action: "close",
        at: NOW,
        error: new DaemonApiError("repo petal has a task that is still running", {
          code: "repo-busy",
          status: 409,
        }),
      },
    };
    const missing: WorkspaceState = {
      ...loaded(),
      repos: [{ ...PETAL, pathPresent: false }, KATHA],
    };
    const page = render(
      sidebar(missing, { onAddRepo, onCloseRepo, onRemoveRepo, repoNotices, column: COLUMN }),
    );
    expect(page.container.querySelector('[aria-label="Resize sidebar"]')).not.toBeNull();
    expect(page.container.textContent).toContain("Not found: /tmp/petal");
    expect(page.container.textContent).toContain("Close failed for petal");

    click(labelled(page.container, "Add a repo"));
    expect(onAddRepo).toHaveBeenCalledOnce();

    click(labelled(page.container, "Remove petal"));
    expect(onRemoveRepo).toHaveBeenCalledWith(PETAL.id);

    const closeBtn = labelled(page.container, "Close petal");
    click(closeBtn);
    expect(onCloseRepo).toHaveBeenCalledWith(PETAL.id);
    expect(closeBtn.disabled).toBe(true);
    await act(async () => release());
    expect(closeBtn.disabled).toBe(false);
    page.unmount();
  });
});
