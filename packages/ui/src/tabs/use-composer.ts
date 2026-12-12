import type { BotRow } from "@agnostic/core";
import { useMemo, useReducer, useState } from "react";
import type { WorkspaceState } from "../store/workspace-state";
import { NEW_TASK_TAB, readTabs, tabsReducer } from "./tabs-state";
import { useTabsStorage } from "./use-tabs-storage";

/** The open tabs, stored across loads, and what the New task tab starts with. */
export function useComposer(
  state: Pick<WorkspaceState, "loaded" | "repos" | "tasks">,
  bots: BotRow[] | null,
) {
  const [tabs, dispatchTabs] = useReducer(tabsReducer, undefined, () => readTabs(localStorage));
  // What the palette's "Run: <prompt>" seeds the New task tab with; `at` re-seeds a tab already open.
  const [seed, setSeed] = useState<{ prompt: string; at: number } | null>(null);
  const botNames = useMemo(() => bots?.map((bot) => bot.name) ?? null, [bots]);
  useTabsStorage(tabs, state, botNames, dispatchTabs);
  // The sidebar's New task and the tab strip's "+" are the same click with no prompt behind it, so
  // they leave whatever is typed in the tab alone; the palette's Run row replaces it.
  const openNewTask = (prompt: string | null) => {
    if (prompt !== null) {
      setSeed({ prompt, at: Date.now() });
    }
    dispatchTabs({ type: "open", taskId: NEW_TASK_TAB });
  };
  return { tabs, dispatchTabs, seed, openNewTask };
}
