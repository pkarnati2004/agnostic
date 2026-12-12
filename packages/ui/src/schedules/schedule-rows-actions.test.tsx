// @vitest-environment happy-dom
import type { ScheduleRow } from "@agnostic/core";
import { DaemonApiError, formatTrigger } from "@agnostic/core/browser";
import { act } from "react";
import { afterAll, describe, expect, it, vi } from "vitest";
import { botRun } from "../run/run-fixture";
import { click, render } from "../test/render";
import { stubClient } from "../test/workspace-fixture";
import { formatLocalTime } from "../time/local-time";
import { scheduleRow } from "./schedule-fixture";
import { ScheduleRows } from "./schedule-rows";

vi.stubEnv("TZ", "Asia/Kolkata");
afterAll(() => vi.unstubAllEnvs());

const NEXT = "2026-12-10T13:00:00.000Z";
const LAST = "2026-12-09T03:15:00.000Z";
const ON = scheduleRow({ id: "sch1", nextRunAt: NEXT, lastRunAt: LAST });
const OTHER = scheduleRow({ id: "sch2", bot: "triage" });
const BAD = scheduleRow({ id: "sch3", problem: "bot file is gone", nextRunAt: null });

function draw(rows: ScheduleRow[], client = stubClient(), showBot = true) {
  const on = { onOpenTask: vi.fn(), onChanged: vi.fn(), onStarted: vi.fn() };
  const rendered = render(
    <ScheduleRows rows={rows} client={client} tasks={{}} showBot={showBot} {...on} />,
  );
  return { ...rendered, ...on };
}

const line = (container: HTMLElement, id: string) =>
  container.querySelector(`[data-schedule="${id}"]`) as HTMLElement;

const action = (container: HTMLElement, id: string, label: string) => {
  const found = [...line(container, id).querySelectorAll("button")].find(
    (one) => one.textContent === label,
  );
  if (found === undefined) {
    throw new Error(`no "${label}" in ${id}`);
  }
  return found;
};

describe("ScheduleRows text", () => {
  it("prints next and last run through formatLocalTime", () => {
    const { container, unmount } = draw([ON]);
    const cells = [...line(container, "sch1").querySelectorAll("td")].map((one) => one.textContent);
    expect(cells[1]).toBe(formatTrigger(ON.trigger));
    expect(cells[2]).toBe(formatLocalTime(NEXT));
    expect(cells[3]).toBe(formatLocalTime(LAST));
    expect(cells[2]).toBe("2026-12-10 18:30");
    unmount();
  });

  it("draws a problem in the failed tone and a healthy state in the muted one", () => {
    const { container, unmount } = draw([ON, BAD]);
    const states = (id: string) => line(container, id).querySelectorAll("td")[4] as HTMLElement;
    expect(states("sch3").textContent).toBe("problem: bot file is gone");
    expect(states("sch3").className).toContain("--status-failed");
    expect(states("sch1").className).not.toContain("--status-failed");
    unmount();
  });

  it("draws paused rows with Resume and enabled rows with Pause", () => {
    const paused = scheduleRow({ id: "sch4", enabled: false });
    const { container, unmount } = draw([ON, paused]);
    expect(action(container, "sch1", "Pause")).toBeDefined();
    expect(action(container, "sch4", "Resume")).toBeDefined();
    expect(line(container, "sch4").querySelectorAll("td")[4]?.textContent).toBe("paused");
    unmount();
  });

  it("draws the bot column only when showBot is true", () => {
    const withBot = draw([OTHER]);
    expect(withBot.container.querySelectorAll("th")).toHaveLength(6);
    expect(line(withBot.container, "sch2").querySelector("td")?.textContent).toBe("triage");
    withBot.unmount();
    const without = draw([OTHER], stubClient(), false);
    expect(without.container.querySelectorAll("th")).toHaveLength(5);
    expect(without.container.textContent).not.toContain("triage");
    without.unmount();
  });

  it("keeps the rows in the order given", () => {
    const { container, unmount } = draw([OTHER, ON]);
    const ids = [...container.querySelectorAll("[data-schedule]")].map((one) =>
      one.getAttribute("data-schedule"),
    );
    expect(ids).toEqual(["sch2", "sch1"]);
    unmount();
  });
});

describe("ScheduleRows requests", () => {
  it("sends one request per click, for the row clicked", async () => {
    const pauseSchedule = vi.fn(() => Promise.resolve({ schedule: ON }));
    const runSchedule = vi.fn(() =>
      Promise.resolve({ schedule: OTHER, task: botRun(), attach: null }),
    );
    const { container, unmount } = draw([ON, OTHER], stubClient({ pauseSchedule, runSchedule }));
    await act(async () => click(action(container, "sch1", "Pause")));
    await act(async () => click(action(container, "sch2", "Run now")));
    expect(pauseSchedule).toHaveBeenCalledTimes(1);
    expect(pauseSchedule).toHaveBeenCalledWith("sch1");
    expect(runSchedule).toHaveBeenCalledTimes(1);
    expect(runSchedule).toHaveBeenCalledWith("sch2");
    unmount();
  });

  it("sends nothing for a second click while the first is pending", async () => {
    const pauseSchedule = vi.fn(() => new Promise<{ schedule: ScheduleRow }>(() => undefined));
    const runSchedule = vi.fn();
    const { container, onChanged, unmount } = draw(
      [ON],
      stubClient({ pauseSchedule, runSchedule }),
    );
    click(action(container, "sch1", "Pause"));
    click(action(container, "sch1", "Pause"));
    click(action(container, "sch1", "Run now"));
    expect(pauseSchedule).toHaveBeenCalledTimes(1);
    expect(runSchedule).not.toHaveBeenCalled();
    expect((action(container, "sch1", "Pause") as HTMLButtonElement).disabled).toBe(true);
    expect(onChanged).not.toHaveBeenCalled();
    unmount();
  });

  it("enables the buttons again after a refusal and tells the page nothing", async () => {
    const refusal = new DaemonApiError("bot daily is not there", {
      code: "bot-not-found",
      status: 404,
      hint: "Run agn bot list.",
    });
    const runSchedule = vi.fn(() => Promise.reject(refusal));
    const { container, onChanged, onStarted, unmount } = draw([ON], stubClient({ runSchedule }));
    await act(async () => click(action(container, "sch1", "Run now")));
    expect(container.textContent).toContain("bot daily is not there");
    expect(container.textContent).toContain("Run agn bot list.");
    expect((action(container, "sch1", "Run now") as HTMLButtonElement).disabled).toBe(false);
    expect(onChanged).not.toHaveBeenCalled();
    expect(onStarted).not.toHaveBeenCalled();
    unmount();
  });

  it("clears the refusal when the next request starts", async () => {
    const pauseSchedule = vi
      .fn()
      .mockRejectedValueOnce(new Error("agnd did not answer"))
      .mockResolvedValueOnce({ schedule: ON });
    const { container, unmount } = draw([ON], stubClient({ pauseSchedule }));
    await act(async () => click(action(container, "sch1", "Pause")));
    expect(container.textContent).toContain("agnd did not answer");
    await act(async () => click(action(container, "sch1", "Pause")));
    expect(container.textContent).not.toContain("agnd did not answer");
    unmount();
  });

  it("tells the page to re-read after Run now, after handing it the task", async () => {
    const task = botRun();
    const order: string[] = [];
    const runSchedule = () => Promise.resolve({ schedule: ON, task, attach: null });
    const { container, onChanged, onStarted, unmount } = draw([ON], stubClient({ runSchedule }));
    onStarted.mockImplementation(() => order.push("started"));
    onChanged.mockImplementation(() => order.push("changed"));
    await act(async () => click(action(container, "sch1", "Run now")));
    expect(order).toEqual(["started", "changed"]);
    unmount();
  });
});
