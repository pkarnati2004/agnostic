import { BookOpen, Bot, CalendarClock, Plug, Plus } from "lucide-react";
import { describe, expect, it, vi } from "vitest";
import { filterCommands } from "./filter-commands";
import { type PaletteHandlers, paletteCommands } from "./palette-commands";

function handlers(): PaletteHandlers {
  return {
    newTask: vi.fn(),
    recommend: vi.fn(),
    stop: vi.fn(),
    resume: vi.fn(),
    handoff: vi.fn(),
    openInEditor: vi.fn(),
    createPr: vi.fn(),
    update: vi.fn(),
    commit: vi.fn(),
    archive: vi.fn(),
    delete: vi.fn(),
    showCost: vi.fn(),
    settings: vi.fn(),
    addRepo: vi.fn(),
    sync: vi.fn(),
    newBot: vi.fn(),
    openBot: vi.fn(),
    schedules: vi.fn(),
    memory: vi.fn(),
    connections: vi.fn(),
  };
}

function commands(bots: string[], on: PaletteHandlers = handlers()) {
  return paletteCommands({ query: "", activeTask: null, repo: null, uncommitted: null, bots }, on);
}

/** The rows after Settings and before Add repo. */
function afterSettings(bots: string[]) {
  const rows = commands(bots);
  const from = rows.findIndex((row) => row.id === "settings") + 1;
  return rows.slice(
    from,
    rows.findIndex((row) => row.id === "add-repo"),
  );
}

describe("the palette's bot rows", () => {
  it("lists the four fixed rows then one row per bot, after Settings", () => {
    const rows = afterSettings(["daily", "triage"]);
    expect(rows.map((row) => row.label)).toEqual([
      "New bot",
      "Schedules",
      "Memory",
      "Connections",
      "Bot daily",
      "Bot triage",
    ]);
    expect(rows.map((row) => row.icon)).toEqual([Plus, CalendarClock, BookOpen, Plug, Bot, Bot]);
    expect(rows.every((row) => row.group === "commands")).toBe(true);
    expect(rows[4]?.hint).toBe("opens the bot");
  });

  it("lists the four fixed rows only with no bots", () => {
    expect(afterSettings([]).map((row) => row.id)).toEqual([
      "new-bot",
      "schedules",
      "memory",
      "connections",
    ]);
  });

  it("gives each bot row an id of its own", () => {
    const ids = afterSettings(["daily", "triage"]).map((row) => row.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("runs each row's handler", () => {
    const on = handlers();
    const rows = commands(["daily", "triage"], on);
    const run = (label: string) => rows.find((row) => row.label === label)?.run();
    run("New bot");
    run("Schedules");
    run("Memory");
    run("Connections");
    run("Bot triage");
    expect(on.newBot).toHaveBeenCalledTimes(1);
    expect(on.schedules).toHaveBeenCalledTimes(1);
    expect(on.memory).toHaveBeenCalledTimes(1);
    expect(on.connections).toHaveBeenCalledTimes(1);
    expect(on.openBot).toHaveBeenCalledWith("triage");
    expect(on.openBot).toHaveBeenCalledTimes(1);
  });

  it("keeps New bot and the bot rows for the query bot", () => {
    const kept = filterCommands(commands(["daily", "triage"]), "bot").map((row) => row.label);
    expect(kept).toEqual(["New bot", "Bot daily", "Bot triage"]);
  });
});
