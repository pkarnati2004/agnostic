import { BookOpen, CalendarClock, Home, Plug } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../class-names";
import type { SettingsSectionId } from "../settings/settings-sections";
import { MEMORY_TAB, NEW_TASK_TAB, SCHEDULES_TAB } from "../tabs/tabs-state";

type WorkspaceNavProps = {
  selectedId: string | null;
  scheduleCount: number;
  onHome: () => void;
  onSchedules: () => void;
  onMemory: () => void;
  onSettings: (section: SettingsSectionId) => void;
};

/** Top global navigation zone inside the Liquid Glass rail (Home, Schedules, Memory, Connections). */
export function WorkspaceNav(props: WorkspaceNavProps) {
  return (
    <nav aria-label="Workspace" className="flex flex-col gap-0.5 px-2.5 pt-3">
      <span className="px-2 pb-1 text-muted-foreground type-label">Workspace</span>
      <NavRow
        label="Home"
        active={props.selectedId === null || props.selectedId === NEW_TASK_TAB}
        icon={<Home className="size-3.5 shrink-0" />}
        onClick={props.onHome}
      />
      <NavRow
        label="Schedules"
        active={props.selectedId === SCHEDULES_TAB}
        badge={props.scheduleCount > 0 ? String(props.scheduleCount) : undefined}
        icon={<CalendarClock className="size-3.5 shrink-0" />}
        onClick={props.onSchedules}
      />
      <NavRow
        label="Memory"
        active={props.selectedId === MEMORY_TAB}
        icon={<BookOpen className="size-3.5 shrink-0" />}
        onClick={props.onMemory}
      />
      <NavRow
        label="Connections"
        active={false}
        icon={<Plug className="size-3.5 shrink-0" />}
        onClick={() => props.onSettings("connections")}
      />
    </nav>
  );
}

function NavRow(props: {
  label: string;
  active: boolean;
  badge?: string;
  icon: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      className={cn(
        "flex h-8 items-center gap-2.5 rounded-xl px-2.5 text-left text-[13px] transition-colors",
        props.active
          ? "glass-card-active font-medium text-foreground"
          : "text-sidebar-foreground/85 hover:bg-sidebar-accent/60 hover:text-foreground",
      )}
    >
      <span className={props.active ? "text-foreground" : "text-muted-foreground"}>
        {props.icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{props.label}</span>
      {props.badge !== undefined && (
        <span className="rounded-full bg-secondary px-1.5 py-px text-[11px] text-muted-foreground">
          {props.badge}
        </span>
      )}
    </button>
  );
}
