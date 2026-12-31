import {
  BookOpen,
  Bot,
  CalendarClock,
  CircleDot,
  Columns4,
  FolderKanban,
  Plus,
  X,
} from "lucide-react";
import { cn } from "../class-names";
import { Badge } from "../components/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/tooltip";
import { StatusGlyph } from "../status/status-glyph";
import type { TabItem } from "./tab-items";

type TabStripProps = {
  tabs: TabItem[];
  activeId: string | null;
  repoNames: ReadonlyMap<string, string>;
  onActivate: (tabId: string) => void;
  onClose: (tabId: string) => void;
  onNewTask: () => void;
};

/**
 * The top edge is the whole state of a tab: the ring blue for the one in front, orange while a task
 * is waiting for an answer, whichever tab is in front. The close button is on the tab in front only,
 * so the strip holds still as the pointer crosses it.
 */
const EDGE = {
  active: "shadow-[inset_0_2px_0_var(--ring)]",
  waiting: "shadow-[inset_0_2px_0_var(--status-waiting)]",
  waitingInactive:
    "shadow-[inset_0_2px_0_color-mix(in_srgb,var(--status-waiting)_70%,transparent)]",
} as const;

/** One row of open tabs, in the order they were opened, and the "+" that starts another task. */
export function TabStrip({
  tabs,
  activeId,
  repoNames,
  onActivate,
  onClose,
  onNewTask,
}: TabStripProps) {
  return (
    <div
      role="tablist"
      className="glass-divider mac-drag flex h-11 shrink-0 items-center gap-1.5 overflow-x-auto border-b bg-transparent px-3"
    >
      {tabs.map((tab) => (
        <Tab
          key={tab.id}
          tab={tab}
          active={tab.id === activeId}
          label={title(tab, repoNames)}
          tooltip={tooltip(tab, repoNames)}
          onActivate={() => onActivate(tab.id)}
          onClose={() => onClose(tab.id)}
        />
      ))}
      <button
        type="button"
        aria-label="New task"
        onClick={onNewTask}
        className={cn(
          "mac-no-drag flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent/60 hover:text-foreground",
          "focus-visible:outline-none focus-visible:ring-[2px] focus-visible:ring-ring",
        )}
      >
        <Plus className="size-3.5" />
      </button>
    </div>
  );
}

type TabProps = {
  tab: TabItem;
  active: boolean;
  label: string;
  tooltip: string;
  onActivate: () => void;
  onClose: () => void;
};

function Tab({ tab, active, label, tooltip, onActivate, onClose }: TabProps) {
  return (
    <Tooltip>
      <div
        data-tab={tab.id}
        data-active={active}
        data-status={tab.kind === "task" ? tab.task.status : undefined}
        className={cn(
          "mac-no-drag flex h-7 min-w-0 max-w-[220px] items-center gap-2 rounded-full px-3",
          "type-meta transition-colors",
          active
            ? "glass-card-active text-foreground"
            : "text-muted-foreground hover:bg-accent/40 hover:text-foreground",
          edge(tab, active),
        )}
      >
        <TooltipTrigger asChild>
          <button
            type="button"
            role="tab"
            aria-selected={active}
            className={cn(
              "flex min-w-0 items-center gap-2",
              "focus-visible:outline-none focus-visible:ring-[2px] focus-visible:ring-ring",
            )}
            onClick={onActivate}
          >
            <Mark tab={tab} />
            <span className="truncate">{label}</span>
            {tab.kind === "compare" && <Badge variant="count">{tab.agents}</Badge>}
          </button>
        </TooltipTrigger>
        {active && (
          <button
            type="button"
            aria-label={`Close ${label}`}
            className={cn(
              "shrink-0 rounded-sm text-muted-foreground hover:text-foreground",
              "focus-visible:outline-none focus-visible:ring-[2px] focus-visible:ring-ring",
            )}
            onClick={onClose}
          >
            <X className="size-3" />
          </button>
        )}
      </div>
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  );
}

/** A waiting task keeps its edge whatever else is in front: it is the one thing a tab must say. */
function edge(tab: TabItem, active: boolean): string | false {
  if (tab.kind === "task" && tab.task.status === "waiting") {
    return active ? EDGE.waiting : EDGE.waitingInactive;
  }
  return active && EDGE.active;
}

/** The status dot for a terminal; every other tab carries the icon of what it opens. */
const MARKS = {
  compare: Columns4,
  new: Plus,
  queue: CircleDot,
  bots: Bot,
  bot: Bot,
  "new-bot": Plus,
  schedules: CalendarClock,
  memory: BookOpen,
  project: FolderKanban,
};

function Mark({ tab }: { tab: TabItem }) {
  if (tab.kind === "task") {
    return <StatusGlyph status={tab.task.status} size="tab" />;
  }
  const Icon = MARKS[tab.kind];
  return <Icon className="size-3.5 shrink-0" />;
}

function title(tab: TabItem, repoNames: ReadonlyMap<string, string>): string {
  switch (tab.kind) {
    case "task":
      return tab.task.title;
    case "compare":
      return tab.title;
    case "new":
      return "New task";
    case "queue":
      return "Queue";
    case "bots":
      return "Bots";
    case "bot":
      return tab.name;
    case "new-bot":
      return "New bot";
    case "schedules":
      return "Schedules";
    case "memory":
      return "Memory";
    case "project":
      return repoNames.get(tab.repoId) ?? "Project";
  }
}

function tooltip(tab: TabItem, repoNames: ReadonlyMap<string, string>): string {
  switch (tab.kind) {
    case "compare":
      return `${tab.title} · compare, ${tab.agents} agents`;
    case "task":
      return `${tab.task.title} · ${repoNames.get(tab.task.repoId) ?? "unknown repo"}`;
    case "bot":
      return `${tab.name} · bot`;
    case "project":
      return `${repoNames.get(tab.repoId) ?? "Project"} · workspace`;
    default:
      return title(tab, repoNames);
  }
}
