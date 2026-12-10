// @vitest-environment happy-dom
import type { ScheduleRow, Task } from "@agnostic/core";
import { act } from "react";
import { afterAll, describe, expect, it, vi } from "vitest";
import { botRun } from "../run/run-fixture";
import { click, render } from "../test/render";
import { button, stubClient } from "../test/workspace-fixture";
import { scheduleRow } from "./schedule-fixture";
import { ScheduleRows } from "./schedule-rows";

vi.stubEnv("TZ", "America/New_York");
afterAll(() => vi.unstubAllEnvs());

const EVERY = scheduleRow({ id: "sch1" });
const PAUSED = scheduleRow({
  id: "sch2",
  trigger: {
    kind: "daily",
    time: "08:30",
    weekdays: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
  },
  enabled: false,
  lastRunAt: "2026-12-10T13:30:00.000Z",
  lastTaskId: "run1",
});
const WATCH = scheduleRow({
  id: "sch3",
  bot: "triage",
  trigger: { kind: "watch", path: "/Users/me/inbox", quietMs: 30_000, gapMs: 300_000 },
  nextRunAt: null,
  problem: "watch path missing",
});
const RUN = botRun();

function draw(rows: ScheduleRow[], client = stubClient(), showBot = true) {
  const on = { onOpenTask: vi.fn(), onChanged: vi.fn(), onStarted: vi.fn() };
  const rendered = render(
    <ScheduleRows rows={rows} client={client} tasks={{ run1: RUN }} showBot={showBot} {...on} />,
  );
  return { ...rendered, ...on };
}

const cells = (container: HTMLElement, id: string) =>
  [...container.querySelectorAll(`[data-schedule="${id}"] td`)].map((cell) => cell.textContent);

const inRow = (container: HTMLElement, id: string, label: string) => {
  const found = [...container.querySelectorAll(`[data-schedule="${id}"] button`)].find(
    (one) => one.textContent === label,
  );
  if (found === undefined) {
    throw new Error(`no "${label}" in ${id}`);
  }
  return found;
};

describe("ScheduleRows", () => {
  it("draws the columns the CLI prints", () => {
    const { container, unmount } = draw([EVERY, PAUSED, WATCH]);
    expect(cells(container, "sch1").slice(0, 5)).toEqual([
      "daily",
      "every 1h",
      "2026-12-10 08:00",
      "-",
      "on",
    ]);
    expect(cells(container, "sch2").slice(0, 5)).toEqual([
      "daily",
      "daily 08:30",
      "-",
      "2026-12-10 08:30",
      "paused",
    ]);
    expect(cells(container, "sch3").slice(0, 5)).toEqual([
      "triage",
      "watch /Users/me/inbox",
      "-",
      "-",
      "problem: watch path missing",
    ]);
    unmount();
  });

  it("leaves the bot column out on a bot's own tab", () => {
    const { container, unmount } = draw([EVERY], stubClient(), false);
    expect(cells(container, "sch1")[0]).toBe("every 1h");
    expect(container.querySelector("th")?.textContent).toBe("trigger");
    unmount();
  });

  it("pauses an enabled row and resumes a paused one, then tells the page", async () => {
    const pauseSchedule = vi.fn(() => Promise.resolve({ schedule: EVERY }));
    const resumeSchedule = vi.fn(() => Promise.resolve({ schedule: PAUSED }));
    const { container, onChanged, unmount } = draw(
      [EVERY, PAUSED],
      stubClient({ pauseSchedule, resumeSchedule }),
    );
    await act(async () => click(inRow(container, "sch1", "Pause")));
    expect(pauseSchedule).toHaveBeenCalledWith("sch1");
    await act(async () => click(inRow(container, "sch2", "Resume")));
    expect(resumeSchedule).toHaveBeenCalledWith("sch2");
    expect(onChanged).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("runs a schedule now and hands the started task to the page", async () => {
    const task: Task = RUN;
    const runSchedule = vi.fn(() => Promise.resolve({ schedule: EVERY, task, attach: null }));
    const { container, onStarted, unmount } = draw([EVERY], stubClient({ runSchedule }));
    await act(async () => click(inRow(container, "sch1", "Run now")));
    expect(runSchedule).toHaveBeenCalledWith("sch1");
    expect(onStarted).toHaveBeenCalledWith(task);
    unmount();
  });

  it("asks before removing, then removes on confirm", async () => {
    const removeSchedule = vi.fn(() => Promise.resolve({ schedule: EVERY }));
    const { container, onChanged, unmount } = draw([EVERY], stubClient({ removeSchedule }));
    click(inRow(container, "sch1", "Remove…"));
    expect(document.body.textContent).toContain("daily · every 1h. Runs it started stay.");
    expect(removeSchedule).not.toHaveBeenCalled();
    await act(async () => click(button("Remove schedule")));
    expect(removeSchedule).toHaveBeenCalledWith("sch1");
    expect(onChanged).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("links the last run to its tab when the page has the task", () => {
    const { container, onOpenTask, unmount } = draw([PAUSED]);
    click(inRow(container, "sch2", "2026-12-10 08:30"));
    expect(onOpenTask).toHaveBeenCalledWith("run1");
    unmount();
  });

  it("draws a refusal under the table", async () => {
    const pauseSchedule = () => Promise.reject(new Error("agnd did not answer"));
    const { container, unmount } = draw([EVERY], stubClient({ pauseSchedule }));
    await act(async () => click(inRow(container, "sch1", "Pause")));
    expect(container.textContent).toContain("agnd did not answer");
    unmount();
  });

  it("keeps each row's own call pending when another row's answers", async () => {
    let answerA: () => void = () => undefined;
    const pauseSchedule = vi.fn((id: string) =>
      id === "sch1"
        ? new Promise<{ schedule: ScheduleRow }>((resolve) => {
            answerA = () => resolve({ schedule: EVERY });
          })
        : new Promise<{ schedule: ScheduleRow }>(() => undefined),
    );
    const other = scheduleRow({ id: "sch4" });
    const { container, unmount } = draw([EVERY, other], stubClient({ pauseSchedule }));
    click(inRow(container, "sch1", "Pause"));
    click(inRow(container, "sch4", "Pause"));
    await act(async () => answerA());
    expect((inRow(container, "sch1", "Pause") as HTMLButtonElement).disabled).toBe(false);
    expect((inRow(container, "sch4", "Pause") as HTMLButtonElement).disabled).toBe(true);
    expect((inRow(container, "sch4", "Run now") as HTMLButtonElement).disabled).toBe(true);
    unmount();
  });
});
