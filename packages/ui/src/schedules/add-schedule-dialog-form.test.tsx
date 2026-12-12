// @vitest-environment happy-dom
import type { AddScheduleRequest, BotRow, RepoListRow } from "@agnostic/core";
import { DaemonApiError } from "@agnostic/core/browser";
import { act, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { bot } from "../settings/connection-fixture";
import { chooseOption, click, find, openSelect, optionLabels, render } from "../test/render";
import { button, REPO, setValue, stubClient } from "../test/workspace-fixture";
import { AddScheduleDialog } from "./add-schedule-dialog";
import { scheduleRow } from "./schedule-fixture";

const OTHER_REPO: RepoListRow = { ...REPO, id: "repo2", name: "orchard", path: "/tmp/orchard" };
const DAILY = bot("daily", []);
const ONE_REPO: BotRow = {
  ...bot("triage", []),
  limits: { ...bot("triage", []).limits, repos: ["repo2"] },
};

type Props = { open?: boolean; bots?: BotRow[]; preset?: string | null };

function dialog(client: ReturnType<typeof stubClient>, props: Props, on = {}): ReactNode {
  return (
    <AddScheduleDialog
      open={props.open ?? true}
      client={client}
      bots={props.bots ?? [DAILY, ONE_REPO]}
      repos={[REPO, OTHER_REPO]}
      preset={props.preset ?? null}
      onOpenChange={vi.fn()}
      onAdded={vi.fn()}
      {...on}
    />
  );
}

const field = (id: string) => find<HTMLInputElement>(document.body, `#${id}`);
const radio = (label: string) =>
  [...document.querySelectorAll("label")]
    .find((one) => one.textContent === label)
    ?.querySelector("input") as HTMLInputElement;

describe("AddScheduleDialog form", () => {
  it("starts again at each open, on the first bot that can run", () => {
    const client = stubClient();
    const { update, unmount } = render(dialog(client, {}));
    act(() => setValue(field("schedule-time"), "08:30"));
    act(() => setValue(field("schedule-prompt"), "triage"));
    update(dialog(client, { open: false }));
    update(dialog(client, { open: true }));
    expect(field("schedule-time").value).toBe("");
    expect(field("schedule-prompt").value).toBe("");
    expect(find(document.body, '[aria-label="Bot"]').textContent).toContain("daily");
    unmount();
  });

  it("resets the repo when another bot is picked", async () => {
    const addSchedule = vi.fn((_body: AddScheduleRequest) =>
      Promise.resolve({ schedule: scheduleRow() }),
    );
    const { unmount } = render(dialog(stubClient({ addSchedule }), {}));
    chooseOption(openSelect("Repo"), "petal");
    chooseOption(openSelect("Bot"), "triage");
    act(() => setValue(field("schedule-time"), "08:30"));
    await act(async () => click(button("Add schedule")));
    const body = addSchedule.mock.calls[0]?.[0];
    expect(body?.bot).toBe("triage");
    expect(body).not.toHaveProperty("repo");
    unmount();
  });

  it("offers None and the repos the bot's file allows", () => {
    const { unmount } = render(dialog(stubClient(), {}));
    expect(optionLabels(openSelect("Repo"))).toEqual(["None", "petal", "orchard"]);
    unmount();
  });

  it("offers only the repos a limited bot may run in", () => {
    const { unmount } = render(dialog(stubClient(), { preset: "triage" }));
    expect(optionLabels(openSelect("Repo"))).toEqual(["None", "orchard"]);
    unmount();
  });

  it("does not offer a bot whose file has a problem", () => {
    const broken: BotRow = { ...bot("broken", []), problem: "front matter does not parse" };
    const { unmount } = render(dialog(stubClient(), { bots: [broken, DAILY] }));
    expect(optionLabels(openSelect("Bot"))).toEqual(["daily"]);
    unmount();
  });

  it("disables Add schedule with no bot to pick, and says so", () => {
    const broken: BotRow = { ...bot("broken", []), problem: "front matter does not parse" };
    const addSchedule = vi.fn();
    const { unmount } = render(dialog(stubClient({ addSchedule }), { bots: [broken] }));
    expect(document.body.textContent).toContain("No bot can be scheduled. Add a bot first.");
    expect(button("Add schedule").disabled).toBe(true);
    click(button("Add schedule"));
    expect(addSchedule).not.toHaveBeenCalled();
    unmount();
  });

  it("sends an every body with the repo and prompt chosen", async () => {
    const addSchedule = vi.fn((_body: AddScheduleRequest) =>
      Promise.resolve({ schedule: scheduleRow() }),
    );
    const { unmount } = render(dialog(stubClient({ addSchedule }), {}));
    click(radio("Every"));
    act(() => setValue(field("schedule-every"), "90"));
    chooseOption(openSelect("Unit"), "minutes");
    chooseOption(openSelect("Repo"), "orchard");
    act(() => setValue(field("schedule-prompt"), " sweep "));
    await act(async () => click(button("Add schedule")));
    expect(addSchedule).toHaveBeenCalledWith({
      bot: "daily",
      trigger: { kind: "every", everyMs: 5_400_000 },
      repo: "repo2",
      prompt: "sweep",
    });
    unmount();
  });

  it("sends a watch body with the defaults for blank Quiet and Gap", async () => {
    const addSchedule = vi.fn((_body: AddScheduleRequest) =>
      Promise.resolve({ schedule: scheduleRow() }),
    );
    const { unmount } = render(dialog(stubClient({ addSchedule }), {}));
    click(radio("Watch a folder"));
    act(() => setValue(field("schedule-watch"), "/Users/me/inbox"));
    await act(async () => click(button("Add schedule")));
    expect(addSchedule.mock.calls[0]?.[0].trigger).toEqual({
      kind: "watch",
      path: "/Users/me/inbox",
      quietMs: 30_000,
      gapMs: 300_000,
    });
    unmount();
  });

  it("refuses with no weekday checked and sends nothing", async () => {
    const addSchedule = vi.fn();
    const { unmount } = render(dialog(stubClient({ addSchedule }), {}));
    act(() => setValue(field("schedule-time"), "08:30"));
    for (const box of document.querySelectorAll<HTMLInputElement>(
      'fieldset:nth-of-type(2) input[type="checkbox"]',
    )) {
      click(box);
    }
    await act(async () => click(button("Add schedule")));
    expect(document.body.textContent).toContain("a daily schedule needs at least one weekday");
    expect(addSchedule).not.toHaveBeenCalled();
    unmount();
  });

  it("clears a refusal on the next try, and sends once while a request is out", async () => {
    const addSchedule = vi.fn(
      (_body: AddScheduleRequest) =>
        new Promise<{ schedule: ReturnType<typeof scheduleRow> }>(() => undefined),
    );
    const { unmount } = render(dialog(stubClient({ addSchedule }), {}));
    act(() => setValue(field("schedule-time"), "8:30"));
    click(button("Add schedule"));
    expect(document.body.textContent).toContain("is not a time");
    act(() => setValue(field("schedule-time"), "08:30"));
    click(button("Add schedule"));
    expect(document.body.textContent).not.toContain("is not a time");
    click(button("Add schedule"));
    expect(addSchedule).toHaveBeenCalledTimes(1);
    expect(button("Add schedule").disabled).toBe(true);
    unmount();
  });

  it("lets a retry go out after a daemon refusal", async () => {
    const refusal = new DaemonApiError("daemon busy", { code: "daemon-busy", status: 503 });
    const addSchedule = vi
      .fn()
      .mockRejectedValueOnce(refusal)
      .mockResolvedValueOnce({ schedule: scheduleRow() });
    const onAdded = vi.fn();
    const { unmount } = render(dialog(stubClient({ addSchedule }), {}, { onAdded }));
    act(() => setValue(field("schedule-time"), "08:30"));
    await act(async () => click(button("Add schedule")));
    expect(onAdded).not.toHaveBeenCalled();
    await act(async () => click(button("Add schedule")));
    expect(addSchedule).toHaveBeenCalledTimes(2);
    expect(onAdded).toHaveBeenCalledTimes(1);
    unmount();
  });
});
