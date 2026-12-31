import type { QueueRow, RepoListRow, TaskListRow } from "@agnostic/core";
import { ArrowRight, GitBranch, Plus } from "lucide-react";
import { useState } from "react";
import { cn } from "../class-names";
import { Button } from "../components/button";
import { StatusPill } from "../status/status-pill";
import { formatElapsed } from "../time/elapsed";

type Filter = "all" | "needs-you" | "working" | "done";

type QueueViewProps = {
  queue: QueueRow[];
  tasks: TaskListRow[];
  repos: RepoListRow[];
  now: number;
  onOpenTask: (taskId: string) => void;
  onNewTask: () => void;
};

/** Global triage inbox across all projects and bots, replacing browser-tab hunting. */
export function QueueView(props: QueueViewProps) {
  const [filter, setFilter] = useState<Filter>("all");
  const repoNames = new Map(props.repos.map((r) => [r.id, r.name]));
  const queuedIds = new Set(props.queue.map((q) => q.task.id));

  const sortedTasks = [...props.tasks].sort((a, b) => {
    const aPriority = priorityOf(a, queuedIds);
    const bPriority = priorityOf(b, queuedIds);
    if (aPriority !== bPriority) {
      return aPriority - bPriority;
    }
    return b.updatedAt.localeCompare(a.updatedAt);
  });

  const visible = sortedTasks.filter((task) => matchesFilter(task, queuedIds, filter));
  const needsCount = sortedTasks.filter(
    (t) => queuedIds.has(t.id) || t.status === "waiting",
  ).length;
  const workingCount = sortedTasks.filter(
    (t) => t.status === "running" || t.status === "queued",
  ).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="glass-divider flex shrink-0 flex-col gap-3 border-b px-6 pt-5 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="type-serif text-[26px] leading-tight">Queue</h1>
            <p className="mt-0.5 text-muted-foreground text-xs">
              Everything waiting on your decision, running now, or ready to review across all
              projects and bots.
            </p>
          </div>
          <Button size="sm" className="rounded-full px-4" onClick={props.onNewTask}>
            <Plus />
            New task
          </Button>
        </div>
        <div role="tablist" aria-label="Queue filter" className="flex flex-wrap gap-1.5">
          <FilterPill
            active={filter === "all"}
            label={`All (${sortedTasks.length})`}
            onClick={() => setFilter("all")}
          />
          <FilterPill
            active={filter === "needs-you"}
            label={`Needs you (${needsCount})`}
            onClick={() => setFilter("needs-you")}
          />
          <FilterPill
            active={filter === "working"}
            label={`Working (${workingCount})`}
            onClick={() => setFilter("working")}
          />
          <FilterPill
            active={filter === "done"}
            label="Completed"
            onClick={() => setFilter("done")}
          />
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        {visible.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
            <p className="text-muted-foreground text-sm">Nothing in this view right now.</p>
            <Button size="sm" variant="outline" className="rounded-full" onClick={props.onNewTask}>
              <Plus />
              Start a task
            </Button>
          </div>
        ) : (
          <div className="mx-auto flex max-w-[820px] flex-col gap-2.5">
            {visible.map((task) => {
              const needsYou = queuedIds.has(task.id) || task.status === "waiting";
              return (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => props.onOpenTask(task.id)}
                  className={cn(
                    "glass-card flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3.5 text-left transition-all hover:opacity-95",
                    needsYou && "ring-1 ring-[var(--status-waiting)]/35",
                  )}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <StatusPill status={task.status} />
                      <span className="text-muted-foreground type-mono">
                        {repoNames.get(task.repoId) ?? "home"}
                      </span>
                      {task.branch !== null && (
                        <span className="inline-flex items-center gap-1 text-muted-foreground type-mono">
                          <GitBranch className="size-3" />
                          {task.branch}
                        </span>
                      )}
                      <span className="text-muted-foreground">
                        {formatElapsed(task.updatedAt, props.now)} ago
                      </span>
                    </div>
                    <p className="truncate font-medium text-[14.5px] text-foreground">
                      {task.title}
                    </p>
                  </div>
                  <span className="glass-pill inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-xs font-medium text-foreground">
                    {needsYou ? "Answer" : task.status === "done" ? "Review" : "Open"}
                    <ArrowRight className="size-3" />
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function FilterPill({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "rounded-full px-3.5 py-1 text-xs font-medium transition-colors",
        active
          ? "bg-primary text-primary-foreground"
          : "glass-pill text-muted-foreground hover:text-foreground",
      )}
    >
      {label}
    </button>
  );
}

function priorityOf(task: TaskListRow, queuedIds: ReadonlySet<string>): number {
  if (queuedIds.has(task.id) || task.status === "waiting") {
    return 0;
  }
  if (task.status === "running" || task.status === "queued") {
    return 1;
  }
  if (task.status === "failed") {
    return 2;
  }
  return 3;
}

function matchesFilter(task: TaskListRow, queuedIds: ReadonlySet<string>, filter: Filter): boolean {
  switch (filter) {
    case "all":
      return true;
    case "needs-you":
      return queuedIds.has(task.id) || task.status === "waiting" || task.status === "failed";
    case "working":
      return task.status === "running" || task.status === "queued";
    case "done":
      return task.status === "done" || task.status === "stopped";
  }
}
