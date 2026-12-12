// @vitest-environment happy-dom
import type { BotsResponse, ConnectionsResponse, TaskListRow } from "@agnostic/core";
import type { DaemonClient } from "@agnostic/core/browser";
import { act, useMemo, useReducer } from "react";
import { describe, expect, it, vi } from "vitest";
import { useBots } from "../bots/use-bots";
import { taskRow } from "../changes/changes-fixture";
import { bot, FILES, LINEAR } from "../settings/connection-fixture";
import { find, render } from "../test/render";
import { button, buttonWith, PROFILE, setValue, stubClient } from "../test/workspace-fixture";
import { BotTabs } from "./bot-tabs";
import { tabItems } from "./tab-items";
import { NEW_BOT_TAB, type TabsState, tabsReducer } from "./tabs-state";
import { useTabsStorage } from "./use-tabs-storage";

type Pending<T> = { promise: Promise<T>; resolve(value: T): void };

function pending<T>(): Pending<T> {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** The page's wiring of the bot tabs: the real `useBots`, the tab reducer and its prune. */
function Harness(props: {
  client: DaemonClient;
  start: TabsState;
  tasks: Record<string, TaskListRow>;
  onRan: () => void;
  stamp?: number;
}) {
  const bots = useBots(props.client, props.stamp ?? 0);
  const names = useMemo(() => bots.bots?.map((one) => one.name) ?? null, [bots.bots]);
  const [tabs, dispatchTabs] = useReducer(tabsReducer, props.start);
  useTabsStorage(tabs, { loaded: true, repos: [], tasks: props.tasks }, names, dispatchTabs);
  const items = tabItems(tabs.open, props.tasks, names === null ? null : new Set(names));
  return (
    <>
      <div data-testid="open">{tabs.open.join(",")}</div>
      <div data-testid="active">{tabs.active ?? ""}</div>
      <BotTabs
        items={items}
        activeId={tabs.active}
        client={props.client}
        bots={bots}
        profiles={[PROFILE]}
        repos={[]}
        tasks={props.tasks}
        now={0}
        dispatchTabs={dispatchTabs}
        onRan={props.onRan}
        schedules={[]}
        onAddSchedule={() => undefined}
        onSchedulesChanged={() => undefined}
      />
    </>
  );
}

const settle = () =>
  act(async () => {
    for (let turn = 0; turn < 4; turn += 1) {
      await Promise.resolve();
    }
  });

const connections = (...rows: ConnectionsResponse["connections"]): ConnectionsResponse => ({
  connections: rows,
  file: "/Users/you/.agnostic/mcp.yaml",
});

function text(container: HTMLElement, id: string): string {
  return find(container, `[data-testid="${id}"]`).textContent ?? "";
}

describe("BotTabs as the page wires them", () => {
  it("opens a created bot in place of New bot, and a prune before the re-read keeps it", async () => {
    const reread = pending<BotsResponse>();
    const reads = [Promise.resolve({ bots: [], folder: "/m/bots" }), reread.promise];
    const created = bot("triage", []);
    const client = stubClient({
      listBots: () => reads.shift() as Promise<BotsResponse>,
      listConnections: () => Promise.resolve(connections()),
      addBot: () => Promise.resolve({ bot: created }),
    });
    const start = { open: [NEW_BOT_TAB], active: NEW_BOT_TAB };
    const draw = (tasks: Record<string, TaskListRow>) => (
      <Harness client={client} start={start} tasks={tasks} onRan={vi.fn()} />
    );
    const view = render(draw({}));
    await settle();
    act(() => setValue(find(view.container, "#new-bot-name"), "triage"));
    act(() => setValue(find(view.container, "textarea"), "Sort the new issues."));
    await act(async () => button("Create").click());
    await settle();
    expect(text(view.container, "open")).toBe("bot:triage");
    expect(text(view.container, "active")).toBe("bot:triage");
    // A run starts elsewhere: the feed's `task.created` moves the tasks, and the prune runs.
    view.update(draw({ run1: taskRow({ id: "run1" }) }));
    await settle();
    expect(text(view.container, "open")).toBe("bot:triage");
    reread.resolve({ bots: [created], folder: "/m/bots" });
    await settle();
    expect(text(view.container, "open")).toBe("bot:triage");
    view.unmount();
  });

  it("hands a Run now start to onRan", async () => {
    const started = { task: taskRow({ id: "run9", origin: "bot", bot: "daily" }), attach: null };
    const onRan = vi.fn();
    const client = stubClient({
      listBots: () => Promise.resolve({ bots: [bot("daily", [])], folder: "/m/bots" }),
      listConnections: () => Promise.resolve(connections()),
      runBot: () => Promise.resolve(started),
    });
    const start = { open: ["bot:daily"], active: "bot:daily" };
    const view = render(<Harness client={client} start={start} tasks={{}} onRan={onRan} />);
    await settle();
    await act(async () => buttonWith("Run now").click());
    expect(onRan).toHaveBeenCalledWith(started.task);
    view.unmount();
  });

  it("reads the connections again when the bot list is read again", async () => {
    const answers = [connections(LINEAR), connections(LINEAR, FILES)];
    const listConnections = vi.fn(() => Promise.resolve(answers[0] as ConnectionsResponse));
    const listBots = () => Promise.resolve({ bots: [bot("daily", [])], folder: "/m/bots" });
    const client = stubClient({ listBots, listConnections });
    const start = { open: ["bot:daily"], active: "bot:daily" };
    const draw = (stamp: number) => (
      <Harness client={client} start={start} tasks={{}} onRan={vi.fn()} stamp={stamp} />
    );
    const view = render(draw(0));
    await settle();
    expect(view.container.textContent).not.toContain("files");
    // Settings re-reads the bots after it adds a connection; a moved stamp does the same here.
    answers.shift();
    view.update(draw(1));
    await settle();
    expect(view.container.textContent).toContain("files");
    view.unmount();
  });
});
