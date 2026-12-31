import type { BotRow, QueueRow, RepoListRow, ScheduleRow, UsageResponse } from "@agnostic/core";
import type { DaemonApiError } from "@agnostic/core/browser";
import { Columns4, FolderPlus, Trash2, X } from "lucide-react";
import { useState } from "react";
import { cn } from "../class-names";
import { PaneHandle } from "../layout/pane-handle";
import type { PaneColumn } from "../layout/workspace-columns";
import { RepoAvatar } from "../repo/repo-avatar";
import { type RepoNotices, repoNoticeLine } from "../repo/repo-notices";
import type { SettingsSectionId } from "../settings/settings-sections";
import {
  BOTS_TAB,
  MEMORY_TAB,
  projectIdOf,
  projectTabId,
  QUEUE_TAB,
  SCHEDULES_TAB,
} from "../tabs/tabs-state";
import { ClosedSection } from "./closed-section";
import { DaemonFooter, type DaemonState } from "./daemon-footer";
import { closedRepos, type RepoGroup, type SidebarGroups } from "./group-tasks";
import { type ProjectScope, ProjectSwitcher } from "./project-switcher";
import { Rail } from "./rail";
import { repoBadge, repoTasks } from "./rail-badges";
import { SidebarHeader } from "./sidebar-header";
import { WorkspaceNav } from "./workspace-nav";

type SidebarProps = {
  groups: SidebarGroups;
  /** What needs the user, as `GET /queue` answered: powers the Queue badge and rail square. */
  queue: QueueRow[];
  /** Every repo the daemon knows, the closed ones included: only the Closed section draws those. */
  repos: RepoListRow[];
  selectedId: string | null;
  collapsed: boolean;
  /** Whether agnd is answering, and which version: the footer and the rail's dot. */
  daemon: DaemonState;
  /** Live usage read for the floating Machine & Usage footer card. */
  usage?: UsageResponse | null;
  /** The page's 30 s tick. */
  now: number;
  /** Opens a view by id: a task, project, Queue, Bots, Schedules, or Memory. */
  onSelect: (id: string) => void;
  /** Opens a compare view in the centre. */
  onOpenCompare: (compareId: string) => void;
  onNewTask: () => void;
  /** Opens the command palette: searching and running a command are the same box. */
  onSearch: () => void;
  onAddRepo: () => void;
  /** Rejects when the daemon refused; by then the failure is already in `repoNotices`. */
  onCloseRepo: (repoId: string) => Promise<void>;
  onReopenRepo: (repoId: string) => Promise<void>;
  /** Asks the page for the confirmation: the sidebar never removes a repo itself. */
  onRemoveRepo: (repoId: string) => void;
  repoNotices: RepoNotices;
  /** Opens the Settings dialog at a section. */
  onSettings: (section: SettingsSectionId) => void;
  /** `GET /bots` as the page read it, null until the first answer, and that read's failure. */
  bots: BotRow[] | null;
  botsError: DaemonApiError | null;
  schedules: ScheduleRow[];
  /** The page's column for this pane; absent, no handle is drawn. */
  column?: PaneColumn;
  onToggle: () => void;
};

/**
 * Clean 2-zone Liquid Glass rail matching the walkthrough:
 * Zone 1: WORKSPACE (Home, Queue, Bots, Schedules, Memory, Connections)
 * Zone 2: PROJECTS (one-click per-project workspace rows + Switcher + Compares)
 * Footer: Floating frosted Machine & Usage card
 */
export function Sidebar(props: SidebarProps) {
  const { groups, selectedId, onSelect } = props;
  const [openClosed, setOpenClosed] = useState(false);
  const [scope, setScope] = useState<ProjectScope>("all");

  if (props.collapsed) {
    return <Rail {...props} onSettings={() => props.onSettings("appearance")} />;
  }

  const activeProjectId = projectIdOf(selectedId);
  const scopedRepos = filterReposByScope(groups.repos, scope);
  const compares = collectCompares(groups.repos);

  return (
    <aside className="glass-rail relative flex min-h-0 flex-col rounded-[22px]">
      {props.column !== undefined && (
        <PaneHandle edge="right" label="Resize sidebar" column={props.column} />
      )}
      <SidebarHeader
        onNewTask={props.onNewTask}
        onSearch={props.onSearch}
        onToggle={props.onToggle}
      />
      <div className="min-h-0 flex-1 overflow-y-auto pb-3">
        <WorkspaceNav
          selectedId={selectedId}
          queueCount={props.queue.length}
          botCount={props.bots?.length ?? 0}
          scheduleCount={props.schedules.length}
          onHome={props.onNewTask}
          onQueue={() => onSelect(QUEUE_TAB)}
          onBots={() => onSelect(BOTS_TAB)}
          onSchedules={() => onSelect(SCHEDULES_TAB)}
          onMemory={() => onSelect(MEMORY_TAB)}
          onSettings={props.onSettings}
        />

        <section aria-label="Projects" className="mt-4 flex flex-col gap-0.5 px-2.5">
          <div className="flex items-center justify-between px-2.5 pb-1">
            <h2 className="text-muted-foreground type-label">Projects</h2>
            <button
              type="button"
              aria-label="Add a repo"
              title="Add project"
              onClick={props.onAddRepo}
              className="rounded-md p-1 text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
            >
              <FolderPlus className="size-3.5" />
            </button>
          </div>
          <ProjectSwitcher
            repos={props.repos}
            scope={scope}
            onScope={setScope}
            onOpenProject={(repoId) => onSelect(projectTabId(repoId))}
            onAddRepo={props.onAddRepo}
          />
          <div className="mt-1 flex flex-col gap-0.5">
            {scopedRepos.map((group) => (
              <ProjectRow
                key={group.repo.id}
                group={group}
                active={activeProjectId === group.repo.id}
                notice={props.repoNotices[group.repo.id] ?? null}
                onOpen={() => onSelect(projectTabId(group.repo.id))}
                onClose={() => props.onCloseRepo(group.repo.id)}
                onRemove={() => props.onRemoveRepo(group.repo.id)}
              />
            ))}
            {scopedRepos.length === 0 && (
              <p className="px-2.5 py-2 text-muted-foreground text-xs">
                No projects yet. Click + to add a folder.
              </p>
            )}
            {compares.length > 0 && (
              <button
                type="button"
                onClick={() => props.onOpenCompare(compares[0] ?? "")}
                className="mt-1 flex h-8 items-center gap-2.5 rounded-xl px-2.5 text-left text-[12.5px] text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground"
              >
                <Columns4 className="size-3.5 shrink-0" />
                <span className="flex-1 truncate">Compare ({compares.length})</span>
              </button>
            )}
          </div>
        </section>

        <ClosedSection
          repos={closedRepos(props.repos)}
          expanded={openClosed}
          onToggle={() => setOpenClosed(!openClosed)}
          onReopen={props.onReopenRepo}
          onRemove={props.onRemoveRepo}
          notices={props.repoNotices}
        />
      </div>
      <DaemonFooter
        {...props.daemon}
        usage={props.usage}
        onSettings={() => props.onSettings("appearance")}
      />
    </aside>
  );
}

function ProjectRow({
  group,
  active,
  notice,
  onOpen,
  onClose,
  onRemove,
}: {
  group: RepoGroup;
  active: boolean;
  notice: RepoNotices[string] | null;
  onOpen: () => void;
  onClose: () => Promise<void>;
  onRemove: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const badge = repoBadge(repoTasks(group));
  const missing = !group.repo.pathPresent;
  const close = () => {
    setBusy(true);
    void onClose().then(
      () => setBusy(false),
      () => setBusy(false),
    );
  };
  return (
    <div className="flex flex-col">
      <div
        className={cn(
          "group flex h-8.5 items-center gap-1 rounded-xl px-2 transition-all",
          active
            ? "glass-card-active font-medium text-foreground"
            : "text-sidebar-foreground/85 hover:bg-sidebar-accent/60 hover:text-foreground",
        )}
      >
        <button
          type="button"
          onClick={onOpen}
          className="flex min-w-0 flex-1 items-center gap-2.5 text-left text-[13px]"
        >
          <RepoAvatar name={group.repo.name} className="size-5 text-[10px]" />
          <span className="min-w-0 flex-1 truncate">{group.repo.name}</span>
          {badge !== null && (
            <span
              aria-hidden
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: `var(--status-${badge})` }}
            />
          )}
        </button>
        <div className="flex shrink-0 items-center opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
          {missing && (
            <button
              type="button"
              aria-label={`Remove ${group.repo.name}`}
              title={`Remove ${group.repo.name}`}
              onClick={onRemove}
              className="rounded p-1 text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="size-3" />
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            aria-label={`Close ${group.repo.name}`}
            title={`Close ${group.repo.name}`}
            onClick={close}
            className="rounded p-1 text-muted-foreground hover:text-foreground disabled:opacity-40"
          >
            <X className="size-3" />
          </button>
        </div>
      </div>
      {missing && (
        <p className="truncate px-3 pb-1 text-[11px] text-[var(--warning)]">
          Not found: {group.repo.path}
        </p>
      )}
      {notice !== null && (
        <p role="alert" className="px-3 pb-1 text-[11px] text-destructive">
          {repoNoticeLine(notice, group.repo)}
        </p>
      )}
    </div>
  );
}

function filterReposByScope(repos: RepoGroup[], scope: ProjectScope): RepoGroup[] {
  if (scope === "all") {
    return repos;
  }
  if (scope === "none") {
    return [];
  }
  const matched = repos.filter((g) => g.repo.id === scope);
  return matched.length === 0 ? repos : matched;
}

function collectCompares(repos: RepoGroup[]): string[] {
  const ids = new Set<string>();
  for (const group of repos) {
    for (const task of repoTasks(group)) {
      if (task.compareId !== null) {
        ids.add(task.compareId);
      }
    }
  }
  return [...ids];
}
