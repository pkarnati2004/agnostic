import type { QueueRow, TaskStatus } from "@agnostic/core";
import { PanelLeft, Plus, Search, Settings } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { cn } from "../class-names";
import { desktopBridge } from "../desktop/desktop-bridge";
import type { DaemonState } from "./daemon-footer";
import type { RepoGroup, SidebarGroups } from "./group-tasks";
import { IconAction } from "./icon-action";
import { repoBadge, repoTasks } from "./rail-badges";

type RailProps = {
  groups: SidebarGroups;
  /** `GET /queue`'s rows, oldest first: the square counts them and opens the first. */
  queue: QueueRow[];
  daemon: DaemonState;
  onToggle: () => void;
  onNewTask: () => void;
  onSearch: () => void;
  onSelect: (taskId: string) => void;
  onSettings: () => void;
};

/**
 * The sidebar at 52 px, which is what a 13-inch screen gets (TESTING v1 item 7). It keeps the two
 * things the header offers, says which repos want a look, and shows the daemon's dot; the rest of
 * the sidebar is one click away, and a repo's square is that click.
 */
export function Rail(props: RailProps) {
  const { groups, queue, daemon, onToggle, onNewTask, onSearch, onSelect } = props;
  const oldest = queue[0];
  const isDesktop = desktopBridge() !== null;
  return (
    <nav
      className={cn(
        "glass-rail flex flex-col items-center gap-1.5 rounded-[22px]",
        isDesktop ? "pt-11" : "pt-3",
      )}
    >
      <div className="mb-2">
        <IconAction label="Show the sidebar" tooltip="Show the sidebar" onClick={onToggle}>
          <PanelLeft />
        </IconAction>
      </div>
      <Square label="New task" onClick={onNewTask} className="bg-muted">
        <Plus className="size-3.5" />
      </Square>
      <Square label="Search" onClick={onSearch}>
        <Search className="size-3.5 text-muted-foreground" />
      </Square>
      <span aria-hidden className="my-1.5 h-px w-6 bg-sidebar-border" />
      {oldest !== undefined && (
        <Square
          label={`${queue.length} ${queue.length === 1 ? "needs" : "need"} you`}
          onClick={() => onSelect(oldest.task.id)}
          className="font-semibold text-[12px]"
          style={{
            backgroundColor: "color-mix(in srgb, var(--status-waiting) 14%, transparent)",
            color: "var(--status-waiting)",
          }}
        >
          {queue.length}
        </Square>
      )}
      {groups.repos.map((group) => (
        <RepoSquare key={group.repo.id} group={group} onToggle={onToggle} />
      ))}
      <span className="flex-1" />
      <div className="mb-1.5">
        <IconAction label="Settings" tooltip="Settings" onClick={props.onSettings}>
          <Settings />
        </IconAction>
      </div>
      <span
        aria-hidden
        className="mb-4 size-1.5 shrink-0 rounded-full"
        style={{
          backgroundColor:
            daemon.connection === "live" ? "var(--status-running)" : "var(--status-failed)",
        }}
      />
    </nav>
  );
}

/** A repo's initial, with a dot for the worst thing happening in it. Clicking opens the sidebar. */
function RepoSquare({ group, onToggle }: { group: RepoGroup; onToggle: () => void }) {
  const badge = repoBadge(repoTasks(group));
  return (
    <Square
      label={group.repo.name}
      onClick={onToggle}
      className="mt-1.5 font-semibold text-[12px] text-sidebar-foreground"
      badge={badge}
    >
      {group.repo.name.slice(0, 1).toLowerCase()}
    </Square>
  );
}

type SquareProps = {
  label: string;
  onClick: () => void;
  className?: string;
  style?: CSSProperties;
  /** The status the square reports, drawn as an 8 px dot over its top right corner. */
  badge?: TaskStatus | null;
  children: ReactNode;
};

function Square({ label, onClick, className, style, badge, children }: SquareProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      data-badge={badge ?? undefined}
      onClick={onClick}
      style={style}
      className={cn(
        "relative flex size-8 shrink-0 items-center justify-center rounded-lg",
        "hover:bg-sidebar-accent focus-visible:outline-none",
        "focus-visible:ring-2 focus-visible:ring-sidebar-ring",
        className,
      )}
    >
      {children}
      {badge != null && (
        <span
          aria-hidden
          className="absolute -top-0.5 -right-0.5 size-2 rounded-full border-2 border-sidebar"
          style={{ backgroundColor: `var(--status-${badge})` }}
        />
      )}
    </button>
  );
}
