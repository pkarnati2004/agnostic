import { expect, it, vi } from "vitest";
import type { TaskRowActions } from "../sidebar/task-row-actions";
import { usePaletteHandlers } from "./use-palette-handlers";

function deps() {
  return {
    rows: {} as TaskRowActions,
    newTask: vi.fn(),
    handoff: vi.fn(),
    changes: { update: vi.fn(), askCommit: vi.fn() },
    showCost: vi.fn(),
    addRepo: vi.fn(),
    settings: vi.fn(),
    sync: vi.fn(),
    open: vi.fn(),
  };
}

it("opens the bot, New bot, Schedules and Memory tabs by their ids", () => {
  const page = deps();
  const on = usePaletteHandlers(page);
  on.openBot("daily");
  on.newBot();
  on.schedules();
  on.memory();
  expect(page.open.mock.calls.map(([id]) => id)).toEqual([
    "bot:daily",
    "new-bot",
    "schedules",
    "memory",
  ]);
});

it("opens Settings at Connections for the Connections row and at Appearance for Settings", () => {
  const page = deps();
  const on = usePaletteHandlers(page);
  on.connections();
  on.settings();
  expect(page.settings.mock.calls).toEqual([["connections"], ["appearance"]]);
});
