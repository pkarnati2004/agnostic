import type { BotRow, QueueRow, RepoListRow, ScheduleRow } from "@agnostic/core";
import type { DaemonApiError } from "@agnostic/core/browser";
import { useState } from "react";
import { PaneHandle } from "../layout/pane-handle";
import type { PaneColumn } from "../layout/workspace-columns";
import type { RepoNotices } from "../repo/repo-notices";
import type { SettingsSectionId } from "../settings/settings-sections";
import {
  botNameOf,
  botTabId,
  MEMORY_TAB,
  NEW_BOT_TAB,
  projectTabId,
  SCHEDULES_TAB,
} from "../tabs/tabs-state";
import { BotsSection } from "./bots-section";
import { ClosedSection } from "./closed-section";
import { DaemonFooter, type DaemonState } from "./daemon-footer";
import { closedRepos, type SidebarGroups } from "./group-tasks";
import { NeedsYou } from "./needs-you";
import { type ProjectScope, ProjectSwitcher } from "./project-switcher";
import { Rail } from "./rail";
import { ReposSection, useRepoExpansion } from "./repos-section";
import { SidebarHeader } from "./sidebar-header";
import { WorkspaceNav } from "./workspace-nav";

type SidebarProps = {
  groups: SidebarGroups;
  /** What needs the user, as `GET /queue` answered: the Needs you strip and the rail's square. */
  queue: QueueRow[];
  /** Every repo the daemon knows, the closed ones included: only the Closed section draws those. */
  repos: RepoListRow[];
  selectedId: string | null;
  collapsed: boolean;
  /** Whether agnd is answering, and which version: the footer and the rail's dot. */
  daemon: DaemonState;
  /** The page's 30 s tick, which is what keeps the Needs you times honest. */
  now: number;
  /** Opens a tab by id: a task's, a bot's, New bot, Schedules, or Memory. */
  onSelect: (id: string) => void;
  /** Opens the group's Compare view in the centre, which is a tab of its own (ADR 036 Q7). */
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
  /** Opens the Settings dialog at a section: the gear, the rail's gear, the Bots empty row. */
  onSettings: (section: SettingsSectionId) => void;
  /** `GET /bots` as the page read it, null until the first answer, and that read's failure. */
  bots: BotRow[] | null;
  botsError: DaemonApiError | null;
  schedules: ScheduleRow[];
  /** The page's column for this pane; absent, no handle is drawn. */
  column?: PaneColumn;
  onToggle: () => void;
};

/** Every repo and task the daemon knows, with what needs the user at the top. */
export function Sidebar(props: SidebarProps) {
  const { groups, selectedId, onSelect } = props;
  const expansion = useRepoExpansion();
  // Collapsed on every load: Closed is a part the page is not asking you to read.
  const [openClosed, setOpenClosed] = useState(false);
  const [scope, setScope] = useState<ProjectScope>("all");
  if (props.collapsed) {
    return <Rail {...props} onSettings={() => props.onSettings("appearance")} />;
  }
  const repoNames = new Map(groups.repos.map((group) => [group.repo.id, group.repo.name]));
  const scopedGroups = filterGroupsByScope(groups, scope);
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
      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        <WorkspaceNav
          selectedId={selectedId}
          scheduleCount={props.schedules.length}
          onHome={props.onNewTask}
          onSchedules={() => onSelect(SCHEDULES_TAB)}
          onMemory={() => onSelect(MEMORY_TAB)}
          onSettings={props.onSettings}
        />
        <ProjectSwitcher
          repos={props.repos}
          scope={scope}
          onScope={setScope}
          onOpenProject={(repoId) => onSelect(projectTabId(repoId))}
          onAddRepo={props.onAddRepo}
        />
        <NeedsYou
          rows={props.queue}
          repoNames={repoNames}
          selectedId={selectedId}
          now={props.now}
          onSelect={onSelect}
        />
        {scope === "none" ? (
          <div className="px-4 pt-5 text-center text-muted-foreground text-xs">
            <p>Showing home and bot runs only.</p>
            <button
              type="button"
              onClick={() => setScope("all")}
              className="mt-2 rounded-full border border-border px-3 py-1 text-foreground hover:bg-sidebar-accent"
            >
              Show all projects
            </button>
          </div>
        ) : (
          <ReposSection {...props} groups={scopedGroups} expansion={expansion} />
        )}
        <BotsSection
          bots={props.bots}
          error={props.botsError}
          selected={botNameOf(selectedId)}
          onSelect={(name) => onSelect(botTabId(name))}
          onNewBot={() => onSelect(NEW_BOT_TAB)}
          onSchedules={() => onSelect(SCHEDULES_TAB)}
          onMemory={() => onSelect(MEMORY_TAB)}
          onSettings={props.onSettings}
          schedules={props.schedules}
        />
        <ClosedSection
          repos={closedRepos(props.repos)}
          expanded={openClosed}
          onToggle={() => setOpenClosed(!openClosed)}
          onReopen={props.onReopenRepo}
          onRemove={props.onRemoveRepo}
          notices={props.repoNotices}
        />
      </div>
      <DaemonFooter {...props.daemon} onSettings={() => props.onSettings("appearance")} />
    </aside>
  );
}

function filterGroupsByScope(groups: SidebarGroups, scope: ProjectScope): SidebarGroups {
  if (scope === "all" || scope === "none") {
    return groups;
  }
  const matched = groups.repos.filter((group) => group.repo.id === scope);
  return matched.length === 0 ? groups : { ...groups, repos: matched };
}
