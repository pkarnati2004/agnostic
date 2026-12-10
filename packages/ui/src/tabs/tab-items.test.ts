import { describe, expect, it } from "vitest";
import { taskRow } from "../changes/changes-fixture";
import { tabItems } from "./tab-items";
import { MEMORY_TAB, NEW_BOT_TAB, NEW_TASK_TAB, SCHEDULES_TAB } from "./tabs-state";

const TASK = taskRow({ id: "task1", title: "Add the retry budget" });
const SIB_A = taskRow({ id: "sib-a", compareId: "cmp1", createdAt: "2026-09-14T10:00:00.000Z" });
const SIB_B = taskRow({ id: "sib-b", compareId: "cmp1", createdAt: "2026-09-14T10:01:00.000Z" });
const TASKS = { task1: TASK, "sib-a": SIB_A, "sib-b": SIB_B };

describe("tabItems", () => {
  it("maps every id to what it draws, in the order the tabs were opened", () => {
    const open = [
      "task1",
      "compare:cmp1",
      NEW_TASK_TAB,
      "bot:daily",
      NEW_BOT_TAB,
      SCHEDULES_TAB,
      MEMORY_TAB,
    ];
    expect(tabItems(open, TASKS, new Set(["daily"]))).toEqual([
      { kind: "task", id: "task1", task: TASK },
      { kind: "compare", id: "compare:cmp1", title: SIB_A.title, agents: 2 },
      { kind: "new", id: NEW_TASK_TAB },
      { kind: "bot", id: "bot:daily", name: "daily" },
      { kind: "new-bot", id: NEW_BOT_TAB },
      { kind: "schedules", id: SCHEDULES_TAB },
      { kind: "memory", id: MEMORY_TAB },
    ]);
  });

  it("drops a bot the list no longer has once the list is known", () => {
    const items = tabItems(["bot:daily", "bot:gone"], TASKS, new Set(["daily"]));
    expect(items.map((item) => item.id)).toEqual(["bot:daily"]);
  });

  it("draws every bot tab until the bot list first answers", () => {
    const items = tabItems(["bot:daily", "bot:gone"], TASKS, null);
    expect(items.map((item) => item.id)).toEqual(["bot:daily", "bot:gone"]);
  });

  it("drops a task and a compare the page has no rows for", () => {
    expect(tabItems(["task9", "compare:cmp9"], TASKS, null)).toEqual([]);
  });
});
