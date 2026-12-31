import { PanelLeft, Plus, Search } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../class-names";
import { desktopBridge } from "../desktop/desktop-bridge";
import { IconAction } from "./icon-action";
import { paletteHint } from "./shortcut-hint";

type SidebarHeaderProps = {
  onNewTask: () => void;
  /** Opens the command palette, which is where searching happens. */
  onSearch: () => void;
  onToggle: () => void;
};

/**
 * The top of the glass sidebar: leaves clean clearance for macOS inset traffic lights in the
 * desktop app, provides a draggable window handle, and surfaces New task and Search.
 */
export function SidebarHeader({ onNewTask, onSearch, onToggle }: SidebarHeaderProps) {
  const isDesktop = desktopBridge() !== null;
  return (
    <header className="flex shrink-0 flex-col">
      <div
        className={cn(
          "mac-drag flex items-center justify-between pr-3 pl-4",
          isDesktop ? "pt-9 pb-2" : "h-12",
        )}
      >
        <span className="font-mono font-semibold text-[13px] tracking-[-0.01em] text-foreground/90">
          agnostic
        </span>
        <div className="mac-no-drag flex items-center gap-1">
          <IconAction label="Hide the sidebar" tooltip="Hide the sidebar" onClick={onToggle}>
            <PanelLeft />
          </IconAction>
        </div>
      </div>
      <div className="flex flex-col gap-1 px-2.5">
        <HeaderRow
          label="New task"
          onClick={onNewTask}
          className="glass-card-active font-medium text-foreground"
        >
          <Plus className="size-3.5 shrink-0" />
        </HeaderRow>
        <HeaderRow label="Search" onClick={onSearch} hint={paletteHint(navigator.platform)}>
          <Search className="size-3.5 shrink-0 text-muted-foreground" />
        </HeaderRow>
      </div>
    </header>
  );
}

type HeaderRowProps = {
  label: string;
  hint?: string;
  className?: string;
  onClick: () => void;
  children: ReactNode;
};

function HeaderRow({ label, hint, className, onClick, children }: HeaderRowProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex h-8 items-center gap-2 rounded-xl px-2.5 text-left text-[13px]",
        "text-sidebar-foreground transition-colors hover:bg-sidebar-accent/70",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
        className,
      )}
    >
      {children}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {hint !== undefined && (
        <kbd className="glass-pill rounded-md px-1.5 py-px font-mono text-[10.5px] text-muted-foreground">
          {hint}
        </kbd>
      )}
    </button>
  );
}
