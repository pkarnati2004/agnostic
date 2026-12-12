import type { RunRecord, TaskListRow } from "@agnostic/core";
import type { DaemonClient } from "@agnostic/core/browser";
import { RefreshCw } from "lucide-react";
import { type ReactNode, useState } from "react";
import { cn } from "../class-names";
import { Button } from "../components/button";
import { FailureNotice } from "../notice/failure-notice";
import { NoticeLine } from "../notice/notice-line";
import type { TaskNotice } from "../store/task-notices";
import { TaskNoticeLine } from "../task/task-notice-line";
import { missingResultLine, type RunState, recordRows, runStateLine } from "./run-lines";
import { type RunResult, useRunResult } from "./use-run-result";

type RunViewProps = {
  task: TaskListRow;
  client: DaemonClient;
  /** A hidden tab stays mounted, so a run read once is not read again on every tab switch. */
  active: boolean;
  /** This task's latest failure; the view draws the one its own Open as a session raised. */
  failure: TaskNotice | null;
  /** The page's resume: it gives the run a tmux session, and the tab becomes a terminal. */
  onResume: () => Promise<void>;
};

const TONE: Record<RunState["tone"], string> = {
  running: "text-[var(--status-running)]",
  waiting: "text-[var(--status-waiting)]",
  done: "text-foreground",
  failed: "text-[var(--status-failed)]",
  muted: "text-muted-foreground",
};

/** A bot run that never had a terminal: where it stands, what it wrote, and its `run.json`. */
export function RunView({ task, client, active, failure, onResume }: RunViewProps) {
  const run = useRunResult(client, task);
  const record = run.response?.record ?? null;
  return (
    <div data-view="run" hidden={!active} className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <StateLine
        state={runStateLine(task, record)}
        blocked={task.status === "waiting"}
        onResume={onResume}
        refreshing={run.pending}
        onRefresh={run.refresh}
      />
      {failure !== null && failure.host === "overlay" && (
        <TaskNoticeLine notice={failure} task={task} />
      )}
      {run.error !== null && <FailureNotice error={run.error} />}
      <Body task={task} run={run} />
    </div>
  );
}

/** Nothing before the first answer; with no `run.json`, a run that is still starting or one that
 * ended before the runner wrote it. */
function Body({ task, run }: { task: TaskListRow; run: RunResult }) {
  if (run.response === null) {
    return null;
  }
  const { record, result } = run.response;
  if (record !== null) {
    return <RunBody record={record} result={result} />;
  }
  return task.status === "queued" || task.status === "running" ? (
    <NoticeLine tone="info">Starting…</NoticeLine>
  ) : (
    <NoticeLine tone="info">No run.json: the run ended before it wrote one</NoticeLine>
  );
}

function StateLine(props: {
  state: RunState;
  blocked: boolean;
  refreshing: boolean;
  onResume: () => Promise<void>;
  onRefresh: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const resume = () => {
    setBusy(true);
    const done = () => setBusy(false);
    void props.onResume().then(done, done);
  };
  return (
    <div className="flex shrink-0 items-center gap-2.5 border-border border-b px-4 py-2.5">
      <p className={cn("min-w-0 flex-1 truncate text-[13px]", TONE[props.state.tone])}>
        {props.state.text}
      </p>
      {props.blocked && (
        <Button size="sm" disabled={busy} onClick={resume}>
          Open as a session
        </Button>
      )}
      <Button size="sm" variant="ghost" disabled={props.refreshing} onClick={props.onRefresh}>
        <RefreshCw />
        Refresh
      </Button>
    </div>
  );
}

function RunBody({ record, result }: { record: RunRecord; result: string | null }) {
  return (
    <div className="flex flex-col gap-5 px-4 py-4">
      <Section heading="Result">
        {result === null ? (
          <p className="text-muted-foreground text-sm">{missingResultLine(record)}</p>
        ) : (
          // Markdown drawn as the file reads: no renderer ships.
          <section
            data-result
            aria-label="Result"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: a long result scrolls; focus lets a keyboard scroll it.
            tabIndex={0}
            className="whitespace-pre-wrap break-words text-[13px] leading-relaxed"
          >
            {result}
          </section>
        )}
      </Section>
      <Section heading="Run record">
        <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1 text-[12.5px]">
          {recordRows(record).map((row) => (
            <div key={row.label} className="contents">
              <dt className="text-muted-foreground">{row.label}</dt>
              <dd className="min-w-0 break-all type-mono">{row.value}</dd>
            </div>
          ))}
        </dl>
      </Section>
    </div>
  );
}

function Section({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-muted-foreground type-meta">{heading}</h2>
      {children}
    </section>
  );
}
