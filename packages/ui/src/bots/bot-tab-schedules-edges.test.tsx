// @vitest-environment happy-dom
import type { BotRow, ScheduleRow } from "@agnostic/core";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { scheduleRow } from "../schedules/schedule-fixture";
import { bot } from "../settings/connection-fixture";
import { click, find, render } from "../test/render";
import { button, PROFILE, REPO, setValue, stubClient } from "../test/workspace-fixture";
import { BotTab } from "./bot-tab";

const DAILY: BotRow = bot("daily", []);
const HINT = "Run now uses the saved file. Save first to run with these changes.";

function draw(row: BotRow, schedules: ScheduleRow[] = [], client = stubClient()) {
  const on = {
    onOpenTask: vi.fn(),
    onStarted: vi.fn(),
    onSaved: vi.fn(),
    onRemoved: vi.fn(),
    onAddSchedule: vi.fn(),
    onSchedulesChanged: vi.fn(),
  };
  const rendered = render(
    <BotTab
      bot={row}
      client={client}
      active
      profiles={[PROFILE]}
      repos={[REPO]}
      connections={[]}
      tasks={[]}
      now={Date.parse("2026-12-10T09:00:00.000Z")}
      schedules={schedules}
      {...on}
    />,
  );
  return { ...rendered, ...on };
}

const textarea = (container: HTMLElement) => find<HTMLTextAreaElement>(container, "textarea");

describe("BotTab's Schedules block, edges", () => {
  it("says No schedules yet with no table when the bot has none", () => {
    const { container, unmount } = draw(DAILY, [scheduleRow({ bot: "triage" })]);
    const empty = [...container.querySelectorAll("p")].find((p) =>
      p.textContent?.startsWith("No schedules yet"),
    );
    expect(empty?.textContent).toBe("No schedules yet");
    expect(container.querySelector("table")).toBeNull();
    unmount();
  });

  it("enables Add schedule for a bot that parses", () => {
    const { unmount } = draw(DAILY);
    expect(button("Add schedule").disabled).toBe(false);
    unmount();
  });

  it("does not call onAddSchedule from a broken bot's disabled button", () => {
    const broken = { ...DAILY, problem: "front matter does not parse" };
    const { onAddSchedule, unmount } = draw(broken);
    click(button("Add schedule"));
    expect(onAddSchedule).not.toHaveBeenCalled();
    unmount();
  });

  it("tells the page to re-read the schedules after a Pause here", async () => {
    const pauseSchedule = vi.fn(() => Promise.resolve({ schedule: scheduleRow() }));
    const { onSchedulesChanged, unmount } = draw(
      DAILY,
      [scheduleRow()],
      stubClient({ pauseSchedule }),
    );
    await act(async () => click(button("Pause")));
    expect(pauseSchedule).toHaveBeenCalledWith("sch1");
    expect(onSchedulesChanged).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("draws the dirty hint after one edit and drops it after Revert", () => {
    const { container, unmount } = draw(DAILY);
    expect(container.textContent).not.toContain(HINT);
    act(() => setValue(textarea(container), "Changed."));
    expect(container.textContent).toContain(HINT);
    click(button("Revert"));
    expect(container.textContent).not.toContain(HINT);
    expect(textarea(container).value).toBe(DAILY.instructions);
    unmount();
  });

  it("drops the dirty hint once a save answers", async () => {
    const saved = { ...DAILY, instructions: "Saved text." };
    const { container, unmount } = draw(
      DAILY,
      [],
      stubClient({ editBot: () => Promise.resolve({ bot: saved }) }),
    );
    act(() => setValue(textarea(container), "Saved text."));
    expect(container.textContent).toContain(HINT);
    await act(async () => click(button("Save")));
    expect(container.textContent).not.toContain(HINT);
    unmount();
  });
});
