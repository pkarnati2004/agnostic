import { Settings } from "lucide-react";
import type { ConnectionState } from "../store/workspace-state";
import { IconAction } from "./icon-action";

export type DaemonState = {
  /** From `GET /health` on load; null until it answers, and after it fails. */
  version: string | null;
  connection: ConnectionState;
};

/**
 * The foot of the sidebar: whether agnd is answering, and which one. It flips the moment the feed
 * drops, before the banner does, so the two are never both saying nothing (handoff pick 1).
 */
export function DaemonFooter({
  version,
  connection,
  onSettings,
}: DaemonState & { onSettings: () => void }) {
  const live = connection === "live";
  const colour = live ? "var(--status-running)" : "var(--status-failed)";
  return (
    <footer
      className="glass-card mx-2.5 mb-2.5 flex h-10 shrink-0 items-center gap-2 rounded-2xl px-3.5 type-meta"
      style={{ color: live ? undefined : colour }}
    >
      <span
        aria-hidden
        className="size-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: colour }}
      />
      <span className={live ? "flex-1 text-muted-foreground" : "flex-1"}>
        {live ? "agnd running" : "agnd not running"}
      </span>
      {live && version !== null && (
        <span className="font-mono text-[11px] text-muted-foreground">{`v${version}`}</span>
      )}
      <IconAction label="Settings" tooltip="Settings" onClick={onSettings} className="-mr-2 size-6">
        <Settings />
      </IconAction>
    </footer>
  );
}
