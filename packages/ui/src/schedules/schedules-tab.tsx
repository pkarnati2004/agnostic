import type { ScheduleRow, Task, TaskListRow } from "@agnostic/core";
import type { DaemonApiError, DaemonClient } from "@agnostic/core/browser";
import { Plus } from "lucide-react";
import { Button } from "../components/button";
import { FailureNotice } from "../notice/failure-notice";
import { ScheduleRows } from "./schedule-rows";

type SchedulesTabProps = {
  client: DaemonClient;
  /** Null until `GET /schedules` first answers. */
  schedules: ScheduleRow[] | null;
  error: DaemonApiError | null;
  tasks: Record<string, TaskListRow>;
  onOpenTask: (taskId: string) => void;
  onChanged: () => void;
  onStarted: (task: Task) => void;
  /** Opens the page's Add schedule dialog with no bot picked. */
  onAddSchedule: () => void;
};

/** Every schedule on this machine, as `agn schedule list` prints them, with their actions. */
export function SchedulesTab(props: SchedulesTabProps) {
  const { schedules } = props;
  const empty = schedules !== null && schedules.length === 0;
  const add = (
    <span>
      <Button onClick={props.onAddSchedule}>
        <Plus />
        Add schedule
      </Button>
    </span>
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="flex w-full max-w-[1080px] flex-col gap-4 p-6">
        <div className="flex items-center gap-3">
          <h2 className="min-w-0 flex-1 truncate font-semibold text-[17px]">Schedules</h2>
          {!empty && add}
        </div>
        {props.error !== null && <FailureNotice error={props.error} className="border-b-0 px-0" />}
        {schedules === null && props.error === null && (
          <p className="text-muted-foreground type-meta">Loading…</p>
        )}
        {empty && (
          <div className="flex flex-col items-start gap-3">
            <p className="text-muted-foreground text-sm">No schedules yet</p>
            {add}
          </div>
        )}
        {schedules !== null && schedules.length > 0 && (
          <ScheduleRows
            rows={schedules}
            client={props.client}
            tasks={props.tasks}
            showBot
            onOpenTask={props.onOpenTask}
            onChanged={props.onChanged}
            onStarted={props.onStarted}
          />
        )}
      </div>
    </div>
  );
}
