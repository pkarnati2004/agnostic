import { PanelLeft } from "lucide-react";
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
 * Minimal top bar of the Liquid Glass rail: macOS inset traffic-light clearance, brand label,
 * compact ⌘K pill, and sidebar collapse button.
 */
export function SidebarHeader({ onSearch, onToggle }: SidebarHeaderProps) {
  const isDesktop = desktopBridge() !== null;
  return (
    <header className="flex shrink-0 flex-col">
      <div
        className={cn(
          "mac-drag flex items-center justify-between gap-2 pr-3 pl-4",
          isDesktop ? "pt-10 pb-2.5" : "h-12",
        )}
      >
        <span className="font-mono font-semibold text-[13px] tracking-[-0.01em] text-foreground/90">
          agnostic
        </span>
        <div className="mac-no-drag flex items-center gap-1">
          <button
            type="button"
            aria-label="Search"
            onClick={onSearch}
            className="glass-pill rounded-lg px-2 py-0.5 font-mono text-[11px] text-muted-foreground hover:text-foreground"
          >
            {paletteHint(navigator.platform)}
          </button>
          <IconAction label="Hide the sidebar" tooltip="Hide the sidebar" onClick={onToggle}>
            <PanelLeft />
          </IconAction>
        </div>
      </div>
    </header>
  );
}
