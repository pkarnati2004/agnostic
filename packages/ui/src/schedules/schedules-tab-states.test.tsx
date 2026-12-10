// @vitest-environment happy-dom
import { DaemonApiError } from "@agnostic/core/browser";
import { describe, expect, it, vi } from "vitest";
import { click, render } from "../test/render";
import { stubClient } from "../test/workspace-fixture";
import { scheduleRow } from "./schedule-fixture";
import { SchedulesTab } from "./schedules-tab";

type Rows = ReturnType<typeof scheduleRow>[] | null;

function draw(schedules: Rows, error: DaemonApiError | null = null) {
  const onAddSchedule = vi.fn();
  const rendered = render(
    <SchedulesTab
      client={stubClient()}
      schedules={schedules}
      error={error}
      tasks={{}}
      onOpenTask={vi.fn()}
      onChanged={vi.fn()}
      onStarted={vi.fn()}
      onAddSchedule={onAddSchedule}
    />,
  );
  const adds = () =>
    [...rendered.container.querySelectorAll("button")].filter(
      (one) => one.textContent === "Add schedule",
    );
  return { ...rendered, onAddSchedule, adds };
}

describe("SchedulesTab states", () => {
  it("says Loading… before the first answer, with one Add schedule and no table", () => {
    const { container, adds, unmount } = draw(null);
    expect(container.textContent).toContain("Loading…");
    expect(adds()).toHaveLength(1);
    expect(container.querySelector("table")).toBeNull();
    unmount();
  });

  it("draws the empty state with exactly one Add schedule", () => {
    const { container, adds, onAddSchedule, unmount } = draw([]);
    expect(container.textContent).toContain("No schedules yet");
    expect(container.textContent).not.toContain("Loading…");
    expect(container.querySelector("table")).toBeNull();
    expect(adds()).toHaveLength(1);
    click(adds()[0] as HTMLButtonElement);
    expect(onAddSchedule).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("draws rows with exactly one Add schedule, in the heading", () => {
    const { container, adds, unmount } = draw([scheduleRow()]);
    expect(adds()).toHaveLength(1);
    expect(container.textContent).not.toContain("No schedules yet");
    const heading = container.querySelector("h2")?.parentElement;
    expect(heading?.contains(adds()[0] ?? null)).toBe(true);
    unmount();
  });

  it("draws a failed first read in place of Loading…", () => {
    const error = new DaemonApiError("daemon unreachable", {
      code: "daemon-unreachable",
      status: null,
      hint: "Start agnd.",
    });
    const { container, unmount } = draw(null, error);
    expect(container.textContent).toContain("daemon unreachable");
    expect(container.textContent).not.toContain("Loading…");
    unmount();
  });

  it("keeps the rows beside the error of a later failed read", () => {
    const error = new DaemonApiError("daemon unreachable", {
      code: "daemon-unreachable",
      status: null,
    });
    const { container, unmount } = draw([scheduleRow()], error);
    expect(container.textContent).toContain("daemon unreachable");
    expect(container.querySelectorAll("[data-schedule]")).toHaveLength(1);
    unmount();
  });
});
