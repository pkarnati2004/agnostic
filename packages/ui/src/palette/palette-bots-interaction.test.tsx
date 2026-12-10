// @vitest-environment happy-dom

import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Rendered, render } from "../test/render";
import { CommandPalette } from "./command-palette";
import { handlers, labels, press, type } from "./command-palette-fixture";

let page: Rendered | null = null;

afterEach(() => {
  page?.unmount();
  page = null;
});

function openWith(bots: string[]) {
  const on = handlers();
  const onOpenChange = vi.fn();
  page = render(
    <CommandPalette
      open
      onOpenChange={onOpenChange}
      context={{ activeTask: null, repo: null, uncommitted: null, bots }}
      handlers={on}
      recommend={() => Promise.reject(new Error("unused"))}
      runOn={() => Promise.resolve()}
    />,
  );
  return { on, onOpenChange };
}

describe("the palette's bot rows, driven by keyboard", () => {
  it("lists New bot, Schedules, Memory, Connections then the bots after Settings", () => {
    openWith(["daily", "triage"]);
    const rows = labels();
    const from = rows.indexOf("Settings") + 1;
    expect(rows.slice(from, from + 6)).toEqual([
      "New bot",
      "Schedules",
      "Memory",
      "Connections",
      "Bot daily",
      "Bot triage",
    ]);
  });

  it("finds a bot by name and opens it on Enter, closing the palette", async () => {
    const { on, onOpenChange } = openWith(["daily", "triage"]);
    type("daily");
    expect(labels()).toContain("Bot daily");
    expect(labels()).not.toContain("Bot triage");
    await act(async () => {
      press("Enter");
    });
    expect(on.openBot).toHaveBeenCalledWith("daily");
    expect(on.openBot).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("runs Connections on Enter", async () => {
    const { on, onOpenChange } = openWith([]);
    type("connections");
    await act(async () => {
      press("Enter");
    });
    expect(on.connections).toHaveBeenCalledTimes(1);
    expect(on.openBot).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("shows no bot row when no bot can be opened", () => {
    openWith([]);
    expect(labels().some((label) => label.startsWith("Bot "))).toBe(false);
  });
});
