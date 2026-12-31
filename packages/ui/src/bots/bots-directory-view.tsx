import type { BotRow, Profile, RepoListRow, ScheduleRow, Task, TaskListRow } from "@agnostic/core";
import type { DaemonApiError, DaemonClient } from "@agnostic/core/browser";
import { Bot, Plus } from "lucide-react";
import { useState } from "react";
import { cn } from "../class-names";
import { Button } from "../components/button";
import { FailureNotice } from "../notice/failure-notice";
import type { SettingsSectionId } from "../settings/settings-sections";
import { useConnections } from "../settings/use-connections";
import { BotTab } from "./bot-tab";
import { NewBotTab } from "./new-bot-tab";

type BotsDirectoryViewProps = {
  client: DaemonClient;
  bots: BotRow[] | null;
  error: DaemonApiError | null;
  profiles: Profile[];
  repos: RepoListRow[];
  tasks: Record<string, TaskListRow>;
  now: number;
  schedules: ScheduleRow[];
  onRefreshBots: () => void;
  onRefreshSchedules: () => void;
  onRan: (task: Task) => void;
  onOpenTask: (taskId: string) => void;
  onAddSchedule: (bot: string | null) => void;
  onSettings: (section: SettingsSectionId) => void;
};

/** Split Liquid Glass Bots view: bot list on the left, live bot editor and run history on the right. */
export function BotsDirectoryView(props: BotsDirectoryViewProps) {
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const connections = useConnections(props.client, true);
  const activeRepos = props.repos.filter(
    (repo) => repo.status === "active" && repo.kind !== "home",
  );

  const list = props.bots ?? [];
  const activeBot = creating
    ? null
    : (list.find((b) => b.name === selectedName) ?? list[0] ?? null);

  if (props.error?.code === "memory-not-set") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <Bot className="size-8 text-muted-foreground" />
        <h2 className="type-serif text-[22px]">Set up Memory to create bots</h2>
        <p className="max-w-md text-muted-foreground text-sm">
          Bots live as plain Markdown files inside your memory folder.
        </p>
        <Button size="sm" className="rounded-full" onClick={() => props.onSettings("memory")}>
          Open Memory settings
        </Button>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <section className="glass-divider flex w-[250px] shrink-0 flex-col gap-2 overflow-y-auto border-r p-3">
        <div className="flex items-center justify-between px-2 py-1">
          <h2 className="font-semibold text-[14px]">Bots</h2>
          <Button
            size="sm"
            variant="outline"
            className="h-7 rounded-full px-2.5 text-xs"
            onClick={() => setCreating(true)}
          >
            <Plus className="size-3" />
            New
          </Button>
        </div>
        {props.error !== null && <FailureNotice error={props.error} />}
        {list.length === 0 && !creating && (
          <p className="px-2 text-muted-foreground text-xs">
            No bots yet. Click New to start from coding-lead, daily-brief, or inbox-sorter.
          </p>
        )}
        {list.map((bot) => {
          const active = !creating && activeBot?.name === bot.name;
          const scope =
            bot.limits.repos === "all"
              ? "All projects"
              : `${bot.limits.repos.length} project${bot.limits.repos.length === 1 ? "" : "s"}`;
          return (
            <button
              key={bot.name}
              type="button"
              onClick={() => {
                setCreating(false);
                setSelectedName(bot.name);
              }}
              className={cn(
                "flex flex-col gap-0.5 rounded-2xl p-3 text-left transition-all",
                active ? "glass-card-active" : "glass-card hover:opacity-90",
              )}
            >
              <span className="truncate font-medium text-[13px] text-foreground">{bot.name}</span>
              <span className="truncate text-muted-foreground text-[11.5px]">
                {scope} · {bot.profile}
              </span>
            </button>
          );
        })}
      </section>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {creating || activeBot === null ? (
          <NewBotTab
            active
            client={props.client}
            profiles={props.profiles}
            repos={activeRepos}
            connections={connections.rows ?? []}
            onCreated={(bot) => {
              setCreating(false);
              setSelectedName(bot.name);
              props.onRefreshBots();
            }}
          />
        ) : (
          <BotTab
            key={activeBot.name}
            active
            bot={activeBot}
            client={props.client}
            profiles={props.profiles}
            repos={activeRepos}
            connections={connections.rows ?? []}
            tasks={Object.values(props.tasks)}
            now={props.now}
            schedules={props.schedules}
            onSaved={props.onRefreshBots}
            onRemoved={() => {
              setSelectedName(null);
              props.onRefreshBots();
            }}
            onStarted={props.onRan}
            onOpenTask={props.onOpenTask}
            onAddSchedule={() => props.onAddSchedule(activeBot.name)}
            onSchedulesChanged={props.onRefreshSchedules}
          />
        )}
      </div>
    </div>
  );
}
