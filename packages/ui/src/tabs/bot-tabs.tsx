import type { Profile, RepoListRow, ScheduleRow, Task, TaskListRow } from "@agnostic/core";
import type { DaemonClient } from "@agnostic/core/browser";
import { useEffect } from "react";
import { BotTab } from "../bots/bot-tab";
import { NewBotTab } from "../bots/new-bot-tab";
import type { BotsState } from "../bots/use-bots";
import { useConnections } from "../settings/use-connections";
import type { TabItem } from "./tab-items";
import { botTabId, NEW_BOT_TAB, type TabsAction } from "./tabs-state";

type BotTabsProps = {
  items: TabItem[];
  activeId: string | null;
  client: DaemonClient;
  /** The page's `GET /bots` read; a bot tab draws once its row is known. */
  bots: BotsState;
  profiles: Profile[];
  repos: RepoListRow[];
  tasks: Record<string, TaskListRow>;
  now: number;
  dispatchTabs: (action: TabsAction) => void;
  /** A run the bot tab started: the page puts the row in and opens its tab. */
  onRan: (task: Task) => void;
  schedules: ScheduleRow[];
  onAddSchedule: (bot: string) => void;
  onSchedulesChanged: () => void;
};

/**
 * Every open bot tab and the New bot tab, each kept mounted while open so an unsaved form survives
 * a tab switch. The connection list the forms offer is read while any of them is open.
 */
export function BotTabs(props: BotTabsProps) {
  const { items, activeId, client, dispatchTabs } = props;
  const names = items.flatMap((item) => (item.kind === "bot" ? [item.name] : []));
  const composing = items.some((item) => item.kind === "new-bot");
  const connections = useConnections(client, names.length > 0 || composing);
  const { bots, refresh, adopt } = props.bots;
  // Settings re-reads the bots after it adds or removes a connection, so a new bot list is the cue
  // to read the connections the open forms offer again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `bots` is why the read runs again.
  useEffect(() => connections.refresh(), [bots, connections.refresh]);
  const choices = props.repos.filter((repo) => repo.status === "active" && repo.kind !== "home");
  const shared = {
    client,
    profiles: props.profiles,
    repos: choices,
    connections: connections.rows ?? [],
  };
  const tasks = Object.values(props.tasks);
  return (
    <>
      {names.map((name) => {
        const bot = bots?.find((row) => row.name === name);
        return bot === undefined ? null : (
          <BotTab
            key={name}
            {...shared}
            bot={bot}
            active={activeId === botTabId(name)}
            tasks={tasks}
            now={props.now}
            onOpenTask={(taskId) => dispatchTabs({ type: "open", taskId })}
            onStarted={props.onRan}
            onSaved={refresh}
            schedules={props.schedules}
            onAddSchedule={props.onAddSchedule}
            onSchedulesChanged={props.onSchedulesChanged}
            onRemoved={() => {
              dispatchTabs({ type: "close", taskId: botTabId(name) });
              refresh();
            }}
          />
        );
      })}
      {composing && (
        <NewBotTab
          {...shared}
          active={activeId === NEW_BOT_TAB}
          onCreated={(bot) => {
            adopt(bot);
            dispatchTabs({ type: "close", taskId: NEW_BOT_TAB });
            dispatchTabs({ type: "open", taskId: botTabId(bot.name) });
          }}
        />
      )}
    </>
  );
}
