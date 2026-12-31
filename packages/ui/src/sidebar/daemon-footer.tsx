import type { UsageResponse } from "@agnostic/core";
import { Settings } from "lucide-react";
import type { ConnectionState } from "../store/workspace-state";
import { IconAction } from "./icon-action";

export type DaemonState = {
  /** From `GET /health` on load; null until it answers, and after it fails. */
  version: string | null;
  connection: ConnectionState;
};

/**
 * Floating frosted Machine & Usage card at the foot of the Liquid Glass rail, combining daemon
 * health, compact plan usage meters, and Settings.
 */
export function DaemonFooter({
  version,
  connection,
  usage,
  onSettings,
}: DaemonState & { usage?: UsageResponse | null; onSettings: () => void }) {
  const live = connection === "live";
  const colour = live ? "var(--status-running)" : "var(--status-failed)";
  const meters = compactMeters(usage ?? null);

  return (
    <footer className="glass-card mx-2.5 mb-2.5 flex shrink-0 flex-col gap-1.5 rounded-2xl px-3.5 py-2.5 type-meta">
      <div className="flex items-center gap-2" style={{ color: live ? undefined : colour }}>
        <span
          aria-hidden
          className="size-2 shrink-0 rounded-full"
          style={{ backgroundColor: colour }}
        />
        <span className={live ? "flex-1 font-medium text-foreground" : "flex-1"}>
          {live ? "agnd running" : "agnd not running"}
        </span>
        {live && version !== null && (
          <span className="font-mono text-[10.5px] text-muted-foreground">{`v${version}`}</span>
        )}
        <IconAction
          label="Settings"
          tooltip="Settings"
          onClick={onSettings}
          className="-mr-1.5 size-6"
        >
          <Settings />
        </IconAction>
      </div>
      {meters.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 font-mono text-[11px] text-muted-foreground">
          {meters.map((item) => (
            <span key={item.label} className="truncate">
              {item.label} {item.value}
            </span>
          ))}
        </div>
      )}
    </footer>
  );
}

function compactMeters(usage: UsageResponse | null): { label: string; value: string }[] {
  if (usage === null) {
    return [];
  }
  const limits = new Map(usage.limits.map((l) => [l.harness, l]));
  const seen = new Set<string>();
  const rows: { label: string; value: string }[] = [];
  for (const plan of [...usage.day.plans, ...usage.week.plans]) {
    if (seen.has(plan.harness)) {
      continue;
    }
    seen.add(plan.harness);
    const limit = limits.get(plan.harness);
    const pct = limit?.fiveHour?.usedPercent ?? limit?.week?.usedPercent;
    const label = shortName(plan.harness);
    if (typeof pct === "number") {
      rows.push({ label, value: `${Math.round(pct)}%` });
    } else if (plan.usage.tokens > 0) {
      rows.push({ label, value: compactTokens(plan.usage.tokens) });
    }
    if (rows.length >= 2) {
      break;
    }
  }
  return rows;
}

function shortName(harness: string): string {
  const head = harness.split("-")[0] ?? harness;
  return head.charAt(0).toUpperCase() + head.slice(1);
}

function compactTokens(tokens: number): string {
  if (tokens >= 1_000_000) {
    return `${(tokens / 1_000_000).toFixed(1)}M`;
  }
  if (tokens >= 1_000) {
    return `${Math.round(tokens / 1_000)}k`;
  }
  return String(tokens);
}
