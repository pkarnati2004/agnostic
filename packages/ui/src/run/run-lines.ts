import type { RunRecord, TaskListRow } from "@agnostic/core";
import { isClosed } from "@agnostic/core/browser";
import { formatLocalTime } from "../time/local-time";

/** The run view's first line: where the run stands, and the colour it is drawn in. */
export type RunState = { text: string; tone: "running" | "waiting" | "done" | "failed" | "muted" };

/**
 * The task row says where the run stands; `run.json` adds the refused tools, the failure and the
 * times. Before the runner writes the record, the row's own times stand in for them.
 */
export function runStateLine(task: TaskListRow, record: RunRecord | null): RunState {
  const ended = formatLocalTime(record?.endedAt ?? task.updatedAt);
  switch (task.status) {
    case "queued":
      return { text: "Starting", tone: "muted" };
    case "running":
      return {
        text: `Running unattended since ${formatLocalTime(record?.startedAt ?? task.createdAt)}`,
        tone: "running",
      };
    case "waiting":
      return { text: refusedLine(record?.needed ?? []), tone: "waiting" };
    case "done":
      return { text: `Finished ${ended}`, tone: "done" };
    case "failed": {
      const failure = record?.failure ?? null;
      const text = failure === null ? `Failed at ${ended}` : `Failed: ${failure} at ${ended}`;
      return { text, tone: "failed" };
    }
    case "stopped":
      return { text: `Stopped at ${ended}`, tone: "muted" };
  }
}

/** An unreadable or empty `needed` list still says why the run stopped. */
function refusedLine(needed: string[]): string {
  return needed.length === 0
    ? "Stopped on a refused tool"
    : `Stopped on a refused tool: ${needed.join(", ")}`;
}

/** What `agn result` says when there is no `result.md`, without the task id the tab already shows. */
export function missingResultLine(record: RunRecord): string {
  const ending = record.failure === null ? record.status : `${record.status} (${record.failure})`;
  return isClosed(record.status)
    ? `No result.md: the run ended ${ending}`
    : `No result.md: the run is ${ending}`;
}

/** `run.json` as label and value, in the file's order; a null reads `-`, as the CLI prints it. */
export function recordRows(record: RunRecord): { label: string; value: string }[] {
  const text = (value: string | number | null) => (value === null ? "-" : String(value));
  return [
    { label: "status", value: record.status },
    { label: "needed", value: record.needed.length === 0 ? "-" : record.needed.join(", ") },
    { label: "failure", value: text(record.failure) },
    { label: "exitCode", value: text(record.exitCode) },
    { label: "sessionId", value: text(record.sessionId) },
    { label: "startedAt", value: formatLocalTime(record.startedAt) },
    { label: "endedAt", value: record.endedAt === null ? "-" : formatLocalTime(record.endedAt) },
  ];
}
