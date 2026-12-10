import type { ScheduleRow, Task, TaskListRow } from "@agnostic/core";
import { type DaemonApiError, type DaemonClient, formatTrigger } from "@agnostic/core/browser";
import { useState } from "react";
import { asDaemonApiError } from "../api/error";
import { cn } from "../class-names";
import { Button } from "../components/button";
import { FailureNotice } from "../notice/failure-notice";
import { RemoveScheduleDialog } from "./remove-schedule-dialog";
import { lastText, nextText, scheduleState } from "./schedule-lines";

type ScheduleRowsProps = {
  rows: ScheduleRow[];
  client: DaemonClient;
  /** The page's tasks: a `last` cell links to its run only when the page has that task. */
  tasks: Record<string, TaskListRow>;
  /** False on a bot's own tab, where every row is that bot's. */
  showBot: boolean;
  onOpenTask: (taskId: string) => void;
  /** After a pause, resume or remove here, so the page reads the list again. */
  onChanged: () => void;
  /** The run Run now started: the page puts the row in and opens its tab. */
  onStarted: (task: Task) => void;
};

const CELL = "px-2 py-1.5 text-left align-middle";

/** `agn schedule list` as a table, with the actions the CLI has as subcommands. */
export function ScheduleRows(props: ScheduleRowsProps) {
  const { rows, showBot } = props;
  const actions = useScheduleActions(props);
  const [removing, setRemoving] = useState<ScheduleRow | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <table className="w-full border-collapse text-[13px]">
        <thead className="text-muted-foreground type-label">
          <tr>
            {showBot && <th className={CELL}>bot</th>}
            <th className={CELL}>trigger</th>
            <th className={CELL}>next</th>
            <th className={CELL}>last</th>
            <th className={CELL}>state</th>
            <th className={CELL}>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <ScheduleLine
              key={row.id}
              {...props}
              row={row}
              busy={actions.busy.has(row.id)}
              onToggle={() => (row.enabled ? actions.pause(row) : actions.resume(row))}
              onRun={() => actions.run(row)}
              onRemove={() => setRemoving(row)}
            />
          ))}
        </tbody>
      </table>
      {actions.failure !== null && (
        <FailureNotice error={actions.failure} className="border-b-0 px-0" />
      )}
      <RemoveScheduleDialog
        row={removing}
        client={props.client}
        onOpenChange={(open) => !open && setRemoving(null)}
        onRemoved={props.onChanged}
      />
    </div>
  );
}

type ScheduleLineProps = ScheduleRowsProps & {
  row: ScheduleRow;
  busy: boolean;
  onToggle: () => void;
  onRun: () => void;
  onRemove: () => void;
};

function ScheduleLine({ row, showBot, busy, ...props }: ScheduleLineProps) {
  const state = scheduleState(row);
  const tone = state.tone === "failed" ? "text-[var(--status-failed)]" : "text-muted-foreground";
  return (
    <tr data-schedule={row.id} className="border-border border-t">
      {showBot && <td className={CELL}>{row.bot}</td>}
      <td className={cn(CELL, "type-mono")}>{formatTrigger(row.trigger)}</td>
      <td className={cn(CELL, "type-mono")}>{nextText(row)}</td>
      <td className={cn(CELL, "type-mono")}>
        <LastCell row={row} tasks={props.tasks} onOpenTask={props.onOpenTask} />
      </td>
      <td className={cn(CELL, tone)}>{state.text}</td>
      <td className={cn(CELL, "whitespace-nowrap text-right")}>
        <Button variant="ghost" size="sm" disabled={busy} onClick={props.onToggle}>
          {row.enabled ? "Pause" : "Resume"}
        </Button>
        <Button variant="ghost" size="sm" disabled={busy} onClick={props.onRun}>
          Run now
        </Button>
        <Button variant="ghost" size="sm" onClick={props.onRemove}>
          Remove…
        </Button>
      </td>
    </tr>
  );
}

type LastCellProps = Pick<ScheduleRowsProps, "tasks" | "onOpenTask"> & { row: ScheduleRow };

/** The last run's time, as a link to its tab while the page still has the task. */
function LastCell({ row, tasks, onOpenTask }: LastCellProps) {
  const taskId = row.lastTaskId;
  if (taskId === null || tasks[taskId] === undefined) {
    return lastText(row);
  }
  return (
    <button
      type="button"
      onClick={() => onOpenTask(taskId)}
      className="underline underline-offset-2 hover:text-foreground"
    >
      {lastText(row)}
    </button>
  );
}

/** One action at a time per row; a refusal is drawn under the table, where the click was. */
function useScheduleActions({ client, onChanged, onStarted }: ScheduleRowsProps) {
  // One call in flight per row; rows answer independently, and the last refusal is the one drawn.
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [failure, setFailure] = useState<DaemonApiError | null>(null);
  const done = (id: string) => setBusy((ids) => new Set([...ids].filter((one) => one !== id)));
  const call = <T,>(row: ScheduleRow, request: () => Promise<T>, then: (answer: T) => void) => {
    if (busy.has(row.id)) {
      return;
    }
    setBusy((ids) => new Set([...ids, row.id]));
    setFailure(null);
    request().then(
      (answer) => {
        done(row.id);
        then(answer);
      },
      (cause: unknown) => {
        done(row.id);
        setFailure(asDaemonApiError(cause));
      },
    );
  };
  return {
    busy,
    failure,
    pause: (row: ScheduleRow) => call(row, () => client.pauseSchedule(row.id), onChanged),
    resume: (row: ScheduleRow) => call(row, () => client.resumeSchedule(row.id), onChanged),
    run: (row: ScheduleRow) =>
      call(
        row,
        () => client.runSchedule(row.id),
        (answer) => {
          onStarted(answer.task);
          onChanged();
        },
      ),
  };
}
