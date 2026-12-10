import type { QueueRow } from "@agnostic/core";
import { cn } from "../class-names";
import { queueSecondLine } from "../queue/queue-line";
import { StatusGlyph } from "../status/status-glyph";
import { formatElapsed } from "../time/elapsed";
import { ROW_LINE_TONE } from "./row-lines";
import { Section } from "./section";

type NeedsYouProps = {
  /** `GET /queue`'s rows, oldest first, in the order the daemon sent them. */
  rows: QueueRow[];
  repoNames: ReadonlyMap<string, string>;
  selectedId: string | null;
  /** The page's 30 s tick, so every waiting time on the page reads the same clock. */
  now: number;
  onSelect: (id: string) => void;
};

/**
 * What needs the user, above the repos and nowhere else: tasks asking a question, bot runs blocked
 * on a refused tool, and finished runs nobody has read. A row is the glyph, the title and how long
 * ago it arrived, with a second line for a bot run; the repo is in the row's title attribute,
 * because the row is about the task rather than where it is. An empty queue draws no strip at all.
 */
export function NeedsYou({ rows, repoNames, selectedId, now, onSelect }: NeedsYouProps) {
  if (rows.length === 0) {
    return null;
  }
  return (
    <Section title="Needs you" count={rows.length} tone="waiting">
      {rows.map((row) => (
        <QueueButton
          key={row.task.id}
          row={row}
          repoName={repoNames.get(row.task.repoId) ?? "unknown repo"}
          selected={row.task.id === selectedId}
          now={now}
          onSelect={onSelect}
        />
      ))}
    </Section>
  );
}

type QueueButtonProps = {
  row: QueueRow;
  repoName: string;
  selected: boolean;
  now: number;
  onSelect: (id: string) => void;
};

/** A result is not waiting on anyone, so it takes the plain row colours rather than the halo's. */
function QueueButton({ row, repoName, selected, now, onSelect }: QueueButtonProps) {
  const { task } = row;
  const waits = row.kind !== "result";
  const line = queueSecondLine(row);
  return (
    <button
      type="button"
      title={`${task.title} · ${repoName}`}
      onClick={() => onSelect(task.id)}
      className={cn(
        "flex flex-col gap-0.5 rounded-[7px] px-2 py-[7px] text-left",
        "hover:bg-sidebar-accent focus-visible:outline-none",
        "focus-visible:ring-2 focus-visible:ring-sidebar-ring",
        selected && !waits && "bg-sidebar-accent",
      )}
      style={
        selected && waits
          ? { backgroundColor: "color-mix(in srgb, var(--status-waiting) 9%, transparent)" }
          : undefined
      }
    >
      <span className="flex w-full items-center gap-[9px]">
        <StatusGlyph status={waits ? "waiting" : task.status} />
        <span className="min-w-0 flex-1 truncate text-[13px]">{task.title}</span>
        <span
          className={cn("shrink-0 font-mono text-[11px]", !waits && "text-muted-foreground")}
          style={waits ? { color: "var(--status-waiting)" } : undefined}
        >
          {formatElapsed(task.updatedAt, now)}
        </span>
      </span>
      {line !== null && (
        <span className={cn("truncate pl-[17px] text-[11px]", ROW_LINE_TONE[line.tone])}>
          {line.text}
        </span>
      )}
    </button>
  );
}
