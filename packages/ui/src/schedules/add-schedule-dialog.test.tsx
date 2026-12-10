// @vitest-environment happy-dom
import type { AddScheduleRequest, BotRow } from "@agnostic/core";
import { DaemonApiError, DEFAULT_GAP_MS, DEFAULT_QUIET_MS } from "@agnostic/core/browser";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { bot } from "../settings/connection-fixture";
import { click, find, openSelect, optionLabels, render } from "../test/render";
import { button, REPO, setValue, stubClient } from "../test/workspace-fixture";
import { AddScheduleDialog } from "./add-schedule-dialog";
import { scheduleRow } from "./schedule-fixture";

const DAILY = bot("daily", []);
const BROKEN: BotRow = { ...bot("broken", []), problem: "front matter does not parse" };

function draw(client = stubClient(), preset: string | null = null) {
  const on = { onOpenChange: vi.fn(), onAdded: vi.fn() };
  const rendered = render(
    <AddScheduleDialog
      open
      client={client}
      bots={[DAILY, bot("triage", []), BROKEN]}
      repos={[REPO]}
      preset={preset}
      {...on}
    />,
  );
  return { ...rendered, ...on };
}

const field = (id: string) => find<HTMLInputElement>(document.body, `#${id}`);
const radio = (label: string) => {
  const found = [...document.querySelectorAll("label")].find((one) => one.textContent === label);
  return found?.querySelector("input") as HTMLInputElement;
};

describe("AddScheduleDialog", () => {
  it("sends the daily trigger the fields describe, then closes and hands back the row", async () => {
    const row = scheduleRow();
    const addSchedule = vi.fn((_body: AddScheduleRequest) => Promise.resolve({ schedule: row }));
    const { onAdded, onOpenChange, unmount } = draw(stubClient({ addSchedule }));
    act(() => setValue(field("schedule-time"), "08:30"));
    click(radio("Catch up a missed run when agnd starts"));
    await act(async () => click(button("Add schedule")));
    expect(addSchedule).toHaveBeenCalledTimes(1);
    expect(addSchedule).toHaveBeenCalledWith({
      bot: "daily",
      trigger: {
        kind: "daily",
        time: "08:30",
        weekdays: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
      },
      catchUp: true,
    });
    expect(onAdded).toHaveBeenCalledWith(row);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    unmount();
  });

  it("draws a time the grammar refuses, with its hint, and sends nothing", async () => {
    const addSchedule = vi.fn();
    const { unmount } = draw(stubClient({ addSchedule }));
    act(() => setValue(field("schedule-time"), "8:30"));
    await act(async () => click(button("Add schedule")));
    expect(document.body.textContent).toContain("--daily 8:30 is not a time");
    expect(document.body.textContent).toContain("Write the time as HH:MM, as in 08:30.");
    expect(addSchedule).not.toHaveBeenCalled();
    unmount();
  });

  it("refuses a relative watch path and sends nothing", async () => {
    const addSchedule = vi.fn();
    const { unmount } = draw(stubClient({ addSchedule }));
    click(radio("Watch a folder"));
    act(() => setValue(field("schedule-watch"), "inbox"));
    await act(async () => click(button("Add schedule")));
    expect(document.body.textContent).toContain("watch path inbox is not absolute");
    expect(addSchedule).not.toHaveBeenCalled();
    unmount();
  });

  it("shows the watch defaults as the Quiet and Gap placeholders", () => {
    const { unmount } = draw();
    click(radio("Watch a folder"));
    expect(field("schedule-quiet").placeholder).toBe("30s");
    expect(field("schedule-gap").placeholder).toBe("5m");
    expect(DEFAULT_QUIET_MS).toBe(30_000);
    expect(DEFAULT_GAP_MS).toBe(300_000);
    unmount();
  });

  it("lists the weekdays in the order the trigger prints them", () => {
    const { unmount } = draw();
    const fieldset = [...document.querySelectorAll("fieldset")][1];
    const days = [...(fieldset?.querySelectorAll("label") ?? [])].map((one) => one.textContent);
    expect(days).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
    unmount();
  });

  it("holds the Bot select on the preset bot", async () => {
    const addSchedule = vi.fn((_body: AddScheduleRequest) =>
      Promise.resolve({ schedule: scheduleRow({ bot: "triage" }) }),
    );
    const { unmount } = draw(stubClient({ addSchedule }), "triage");
    const select = find<HTMLButtonElement>(document.body, '[aria-label="Bot"]');
    expect(select.disabled).toBe(true);
    expect(select.textContent).toContain("triage");
    act(() => setValue(field("schedule-time"), "07:00"));
    await act(async () => click(button("Add schedule")));
    expect(addSchedule.mock.calls[0]?.[0].bot).toBe("triage");
    unmount();
  });

  it("keeps a daemon refusal under the fields and stays open", async () => {
    const refusal = new DaemonApiError("bot daily is not there", {
      code: "bot-not-found",
      status: 404,
      hint: "Run agn bot list.",
    });
    const { onOpenChange, unmount } = draw(
      stubClient({ addSchedule: () => Promise.reject(refusal) }),
    );
    act(() => setValue(field("schedule-time"), "08:30"));
    await act(async () => click(button("Add schedule")));
    expect(document.body.textContent).toContain("bot daily is not there");
    expect(document.body.textContent).toContain("Run agn bot list.");
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    unmount();
  });

  it("offers active repos only, the home repo left out", () => {
    const home = { ...REPO, id: "home1", name: "home", kind: "home" as const };
    const closed = { ...REPO, id: "repo2", name: "closed", status: "archived" as const };
    const { unmount } = render(
      <AddScheduleDialog
        open
        client={stubClient()}
        bots={[DAILY]}
        repos={[REPO, home, closed]}
        preset={null}
        onOpenChange={vi.fn()}
        onAdded={vi.fn()}
      />,
    );
    expect(optionLabels(openSelect("Repo"))).toEqual(["None", "petal"]);
    unmount();
  });

  it("says Loading… with Add off until the bots are read, then picks the first", () => {
    const props = { open: true, client: stubClient(), repos: [REPO], preset: null };
    const on = { onOpenChange: vi.fn(), onAdded: vi.fn() };
    const { update, unmount } = render(<AddScheduleDialog {...props} bots={null} {...on} />);
    expect(document.body.textContent).toContain("Loading…");
    expect(button("Add schedule").disabled).toBe(true);
    update(<AddScheduleDialog {...props} bots={[DAILY]} {...on} />);
    expect(find<HTMLButtonElement>(document.body, '[aria-label="Bot"]').textContent).toContain(
      "daily",
    );
    expect(button("Add schedule").disabled).toBe(false);
    unmount();
  });
});
