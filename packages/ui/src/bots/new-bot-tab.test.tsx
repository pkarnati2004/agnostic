// @vitest-environment happy-dom
import type { AddBotRequest } from "@agnostic/core";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { bot, LINEAR } from "../settings/connection-fixture";
import { click, find, render } from "../test/render";
import { button, PROFILE, REPO, setValue, stubClient } from "../test/workspace-fixture";
import { NewBotTab } from "./new-bot-tab";

function draw(addBot: (body: AddBotRequest) => Promise<{ bot: ReturnType<typeof bot> }>) {
  const onCreated = vi.fn();
  const rendered = render(
    <NewBotTab
      client={stubClient({ addBot })}
      active
      profiles={[PROFILE]}
      repos={[REPO]}
      connections={[LINEAR]}
      onCreated={onCreated}
    />,
  );
  return { ...rendered, onCreated };
}

describe("NewBotTab", () => {
  it("waits for a name and instructions before Create", () => {
    const { container, unmount } = draw(vi.fn());
    expect(button("Create").disabled).toBe(true);
    act(() => setValue(find(container, "#new-bot-name"), "triage"));
    expect(button("Create").disabled).toBe(true);
    act(() => setValue(find(container, "textarea"), "  "));
    expect(button("Create").disabled).toBe(true);
    unmount();
  });

  it("creates the bot from the fields in one call, then hands the page the row", async () => {
    const created = bot("triage", []);
    const addBot = vi.fn((_body: AddBotRequest) => Promise.resolve({ bot: created }));
    const { container, onCreated, unmount } = draw(addBot);
    act(() => setValue(find(container, "#new-bot-name"), "triage"));
    act(() => setValue(find(container, "textarea"), "Sort the new issues."));
    await act(async () => click(button("Create")));
    expect(addBot).toHaveBeenCalledWith({
      name: "triage",
      edit: {
        profile: "recommended",
        connections: [],
        limits: {
          repos: "all",
          maxRunning: 2,
          permissionMode: "default",
          allowIgnoreBudget: false,
          allowSkipTests: false,
          allowPush: false,
          allowPr: false,
        },
        instructions: "Sort the new issues.",
      },
    });
    expect(onCreated).toHaveBeenCalledWith(created);
    unmount();
  });
});
