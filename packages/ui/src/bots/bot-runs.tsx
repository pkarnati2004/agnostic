import type { TaskListRow } from "@agnostic/core";
import { cn } from "../class-names";
import { ROW_LINE_TONE, type RowLine } from "../sidebar/row-lines";
import { StatusGlyph } from "../status/status-glyph";
import { formatElapsed } from "../time/elapsed";

const SHOWN = 10;

type BotRunsProps = {
  /** The bot's runs, in any order; the ten newest are drawn. */
  runs: TaskListRow[];
  /** The page's tick, so the times read the same clock as the sidebar. */
  now: number;
  onOpen: (taskId: string) => void;
};

/** The bot's latest runs, newest first; a row opens the run's tab. */
export function BotRuns({ runs, now, onOpen }: BotRunsProps) {
  const newest = [...runs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, SHOWN);
  if (newest.length === 0) {
    return <p className="text-muted-foreground type-meta">No runs yet.</p>;
  }
  return (
    <div className="flex flex-col gap-0.5">
      {newest.map((task) => {
        const line = runLine(task);
        return (
          <button
            key={task.id}
            type="button"
            data-run={task.id}
            onClick={() => onOpen(task.id)}
            className={cn(
              "flex flex-col gap-0.5 rounded-[7px] px-2 py-[7px] text-left",
              "hover:bg-accent focus-visible:outline-none focus-visible:ring-2",
              "focus-visible:ring-ring",
            )}
          >
            <span className="flex w-full items-center gap-[9px]">
              <StatusGlyph status={task.status} />
              <span className="min-w-0 flex-1 truncate text-[13px]">{task.title}</span>
              <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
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
      })}
    </div>
  );
}

/** The words Needs you uses for a finished run; a run still going has its glyph to say so. */
function runLine(task: TaskListRow): RowLine | null {
  if (task.status === "failed") {
    return { text: "run failed", mono: false, tone: "failed" };
  }
  return task.status === "done" ? { text: "result ready", mono: false, tone: "muted" } : null;
}
