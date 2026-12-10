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

/** The tab with no-op handlers, for a test that re-renders it with a new row. */
function tab(row: BotRow, client: ReturnType<typeof stubClient>) {
  return (
    <BotTab
      bot={row}
      client={client}
      active
      profiles={[PROFILE]}
      repos={[REPO]}
      connections={[]}
      tasks={[]}
      now={0}
      schedules={[]}
      onOpenTask={vi.fn()}
      onStarted={vi.fn()}
      onSaved={vi.fn()}
      onRemoved={vi.fn()}
      onAddSchedule={vi.fn()}
      onSchedulesChanged={vi.fn()}
    />
  );
}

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

describe("BotTab's Schedules block", () => {
  it("lists only this bot's schedules, without a bot column", () => {
    const mine = scheduleRow({ id: "sch1" });
    const theirs = scheduleRow({ id: "sch2", bot: "triage" });
    const { container, unmount } = draw(DAILY, [mine, theirs]);
    expect(container.querySelector('[data-schedule="sch1"]')).not.toBeNull();
    expect(container.querySelector('[data-schedule="sch2"]')).toBeNull();
    expect(container.querySelector("th")?.textContent).toBe("trigger");
    unmount();
  });

  it("opens the page's dialog for this bot", () => {
    const { onAddSchedule, unmount } = draw(DAILY);
    click(button("Add schedule"));
    expect(onAddSchedule).toHaveBeenCalledWith("daily");
    unmount();
  });

  it("keeps a broken bot's schedules removable, with Add schedule off", () => {
    const broken = { ...DAILY, problem: "front matter does not parse" };
    const { container, unmount } = draw(broken, [scheduleRow({ problem: "bot invalid" })]);
    expect(container.textContent).toContain("problem: bot invalid");
    expect(button("Remove…")).toBeDefined();
    expect(button("Add schedule").disabled).toBe(true);
    unmount();
  });
});

describe("BotTab's form, against the saved file", () => {
  it("says Run now uses the saved file only while the form has edits", () => {
    const { container, unmount } = draw(DAILY);
    expect(container.textContent).not.toContain(HINT);
    act(() => setValue(textarea(container), "Review the open PRs."));
    expect(container.textContent).toContain(HINT);
    expect(button("Run now").disabled).toBe(false);
    unmount();
  });

  it("reverts to the row the last save answered, not the older prop", async () => {
    const saved = { ...DAILY, instructions: "Saved text." };
    const editBot = vi.fn(() => Promise.resolve({ bot: saved }));
    const { container, unmount } = draw(DAILY, [], stubClient({ editBot }));
    act(() => setValue(textarea(container), "Saved text."));
    await act(async () => click(button("Save")));
    act(() => setValue(textarea(container), "Unsaved edit."));
    click(button("Revert"));
    expect(textarea(container).value).toBe("Saved text.");
    unmount();
  });

  it("keeps an edit when a re-read lands, and Revert then shows the new row", () => {
    const client = stubClient();
    const { container, update, unmount } = render(tab(DAILY, client));
    act(() => setValue(textarea(container), "Unsaved edit."));
    update(tab({ ...DAILY, instructions: "From the re-read." }, client));
    expect(textarea(container).value).toBe("Unsaved edit.");
    click(button("Revert"));
    expect(textarea(container).value).toBe("From the re-read.");
    unmount();
  });

  it("reads the newer row once an edit is typed back to the older one", () => {
    const client = stubClient();
    const { container, update, unmount } = render(tab(DAILY, client));
    act(() => setValue(textarea(container), "Unsaved edit."));
    update(tab({ ...DAILY, instructions: "From the re-read." }, client));
    act(() => setValue(textarea(container), "Do the thing."));
    expect(textarea(container).value).toBe("From the re-read.");
    expect(button("Save").disabled).toBe(true);
    unmount();
  });
});
