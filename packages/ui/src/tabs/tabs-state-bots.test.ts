import { describe, expect, it } from "vitest";
import {
  botNameOf,
  botTabId,
  MEMORY_TAB,
  NEW_BOT_TAB,
  SCHEDULES_TAB,
  tabbableTasks,
  tabsReducer,
} from "./tabs-state";

describe("bot tabs", () => {
  it("names a bot's tab for the bot, and reads the name back", () => {
    expect(botTabId("daily")).toBe("bot:daily");
    expect(botNameOf("bot:daily")).toBe("daily");
    expect(botNameOf("task1")).toBeNull();
    expect(botNameOf("bot:")).toBeNull();
    expect(botNameOf(null)).toBeNull();
  });

  it("keeps the single tabs and the tab of a listed bot, and drops a bot that is gone", () => {
    const keep = tabbableTasks([], {}, ["daily"]);
    for (const id of [NEW_BOT_TAB, SCHEDULES_TAB, MEMORY_TAB, "bot:daily"]) {
      expect(keep(id)).toBe(true);
    }
    expect(keep("bot:gone")).toBe(false);
    const open = { open: ["bot:daily", "bot:gone", SCHEDULES_TAB], active: "bot:gone" };
    expect(tabsReducer(open, { type: "prune", keep })).toEqual({
      open: ["bot:daily", SCHEDULES_TAB],
      active: SCHEDULES_TAB,
    });
  });

  it("keeps every bot tab until the bot list first answers", () => {
    const keep = tabbableTasks([], {}, null);
    expect(keep("bot:daily")).toBe(true);
    expect(keep("bot:gone")).toBe(true);
    expect(keep("task9")).toBe(false);
    const open = { open: ["bot:daily", "bot:gone", "task9"], active: "bot:gone" };
    expect(tabsReducer(open, { type: "prune", keep })).toEqual({
      open: ["bot:daily", "bot:gone"],
      active: "bot:gone",
    });
  });
});
