// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { click, render } from "../test/render";
import { button, stubClient } from "../test/workspace-fixture";
import { scheduleRow } from "./schedule-fixture";
import { SchedulesTab } from "./schedules-tab";

function draw(schedules: ReturnType<typeof scheduleRow>[] | null) {
  const onAddSchedule = vi.fn();
  const rendered = render(
    <SchedulesTab
      client={stubClient()}
      schedules={schedules}
      error={null}
      tasks={{}}
      onOpenTask={vi.fn()}
      onChanged={vi.fn()}
      onStarted={vi.fn()}
      onAddSchedule={onAddSchedule}
    />,
  );
  return { ...rendered, onAddSchedule };
}

describe("SchedulesTab", () => {
  it("offers Add schedule when there are none", () => {
    const { container, onAddSchedule, unmount } = draw([]);
    expect(container.textContent).toContain("No schedules yet");
    click(button("Add schedule"));
    expect(onAddSchedule).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("lists every schedule with its bot, and keeps Add schedule in the heading", () => {
    const { container, unmount } = draw([
      scheduleRow(),
      scheduleRow({ id: "sch2", bot: "triage" }),
    ]);
    expect(container.querySelectorAll("[data-schedule]")).toHaveLength(2);
    expect(container.querySelector("th")?.textContent).toBe("bot");
    expect(button("Add schedule")).toBeDefined();
    unmount();
  });
});
