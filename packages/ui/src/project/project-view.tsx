import type { BotRow, RepoListRow, TaskListRow } from "@agnostic/core";
import type { DaemonClient } from "@agnostic/core/browser";
import { Bot, FolderOpen, GitBranch, Kanban, MessageSquareText, Plus } from "lucide-react";
import { useState } from "react";
import { cn } from "../class-names";
import { Button } from "../components/button";
import { RepoAvatar } from "../repo/repo-avatar";
import type { SettingsSectionId } from "../settings/settings-sections";
import { StatusPill } from "../status/status-pill";
import { formatElapsed } from "../time/elapsed";
import { ProjectBoardPane } from "./project-board-pane";
import { ProjectMemoryPane } from "./project-memory-pane";

type SubTab = "threads" | "board" | "bots" | "memory";

type ProjectViewProps = {
  repo: RepoListRow;
  tasks: TaskListRow[];
  bots: BotRow[];
  now: number;
  client: DaemonClient;
  onOpenTask: (taskId: string) => void;
  onOpenBot: (botName: string) => void;
  onNewBot: () => void;
  onNewTask: (seedPrompt?: string) => void;
  onSettings: (section: SettingsSectionId) => void;
};

const SUB_TABS: { id: SubTab; label: string; Icon: typeof MessageSquareText }[] = [
  { id: "threads", label: "Threads", Icon: MessageSquareText },
  { id: "board", label: "Board", Icon: Kanban },
  { id: "bots", label: "Bots", Icon: Bot },
  { id: "memory", label: "Memory & Docs", Icon: FolderOpen },
];

/** Single-project workspace: Threads, optional Markdown Board, project Bots, and Memory & Docs. */
export function ProjectView(props: ProjectViewProps) {
  const [subTab, setSubTab] = useState<SubTab>("threads");
  const repoTasks = props.tasks.filter((task) => task.repoId === props.repo.id);
  const dedicatedBots = props.bots.filter(
    (bot) => Array.isArray(bot.limits.repos) && bot.limits.repos.includes(props.repo.id),
  );
  const globalBots = props.bots.filter((bot) => bot.limits.repos === "all");

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="flex shrink-0 flex-col gap-3 border-border border-b px-5 pt-4 pb-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <RepoAvatar name={props.repo.name} className="size-8 text-xs" />
            <div className="min-w-0">
              <h1 className="type-serif truncate font-semibold text-[20px]">{props.repo.name}</h1>
              <p className="truncate text-muted-foreground text-xs type-mono">{props.repo.path}</p>
            </div>
          </div>
          <Button size="sm" onClick={() => props.onNewTask()}>
            <Plus />
            New task
          </Button>
        </div>
        <div role="tablist" aria-label="Project sections" className="flex flex-wrap gap-1.5">
          {SUB_TABS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={subTab === id}
              onClick={() => setSubTab(id)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors",
                subTab === id
                  ? "bg-primary text-primary-foreground"
                  : "glass-pill border border-border text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-3.5" />
              {label}
            </button>
          ))}
        </div>
      </header>

      {subTab === "threads" && (
        <ThreadsPane
          repoName={props.repo.name}
          tasks={repoTasks}
          now={props.now}
          onOpenTask={props.onOpenTask}
          onNewTask={() => props.onNewTask()}
        />
      )}
      {subTab === "board" && (
        <ProjectBoardPane
          repo={props.repo}
          client={props.client}
          tasks={repoTasks}
          bots={props.bots}
          onOpenTask={props.onOpenTask}
          onOpenBot={props.onOpenBot}
          onStartTask={(prompt) => props.onNewTask(prompt)}
          onSettings={props.onSettings}
        />
      )}
      {subTab === "bots" && (
        <BotsPane
          repoName={props.repo.name}
          dedicated={dedicatedBots}
          global={globalBots}
          onOpenBot={props.onOpenBot}
          onNewBot={props.onNewBot}
        />
      )}
      {subTab === "memory" && (
        <ProjectMemoryPane repo={props.repo} client={props.client} onSettings={props.onSettings} />
      )}
    </div>
  );
}

function ThreadsPane(props: {
  repoName: string;
  tasks: TaskListRow[];
  now: number;
  onOpenTask: (id: string) => void;
  onNewTask: () => void;
}) {
  if (props.tasks.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <p className="text-muted-foreground text-sm">No tasks in {props.repoName} yet.</p>
        <Button size="sm" variant="outline" onClick={props.onNewTask}>
          <Plus />
          Start a task in {props.repoName}
        </Button>
      </div>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-5">
      {props.tasks.map((task) => (
        <button
          key={task.id}
          type="button"
          onClick={() => props.onOpenTask(task.id)}
          className="glass-card flex items-center justify-between gap-3 rounded-xl border border-border px-4 py-3 text-left hover:bg-accent/50"
        >
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium text-[13.5px] text-foreground">{task.title}</p>
            <div className="mt-1 flex items-center gap-2 text-muted-foreground text-xs">
              <StatusPill status={task.status} />
              {task.branch !== null && (
                <span className="inline-flex items-center gap-1 type-mono">
                  <GitBranch className="size-3" />
                  {task.branch}
                </span>
              )}
              <span>{formatElapsed(task.updatedAt, props.now)} ago</span>
            </div>
          </div>
        </button>
      ))}
    </div>
  );
}

function BotsPane(props: {
  repoName: string;
  dedicated: BotRow[];
  global: BotRow[];
  onOpenBot: (name: string) => void;
  onNewBot: () => void;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-5">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-sm">Dedicated to {props.repoName}</h2>
        <Button size="sm" variant="outline" onClick={props.onNewBot}>
          <Plus />
          New bot
        </Button>
      </div>
      {props.dedicated.length === 0 ? (
        <p className="text-muted-foreground text-xs">
          No bots scoped exclusively to {props.repoName} yet. Set a bot&apos;s repos limit to scope
          it here.
        </p>
      ) : (
        <BotCards bots={props.dedicated} onOpenBot={props.onOpenBot} />
      )}
      <h2 className="pt-2 font-semibold text-sm">Also active here (All projects)</h2>
      {props.global.length === 0 ? (
        <p className="text-muted-foreground text-xs">No global bots configured.</p>
      ) : (
        <BotCards bots={props.global} onOpenBot={props.onOpenBot} />
      )}
    </div>
  );
}

function BotCards({ bots, onOpenBot }: { bots: BotRow[]; onOpenBot: (name: string) => void }) {
  return (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
      {bots.map((bot) => (
        <button
          key={bot.name}
          type="button"
          onClick={() => onOpenBot(bot.name)}
          className="glass-card flex flex-col gap-1 rounded-xl border border-border p-3.5 text-left hover:bg-accent/50"
        >
          <span className="flex items-center gap-2 font-medium text-[13.5px]">
            <Bot className="size-3.5 text-muted-foreground" />
            {bot.name}
          </span>
          <span className="line-clamp-2 text-muted-foreground text-xs">{bot.instructions}</span>
        </button>
      ))}
    </div>
  );
}
