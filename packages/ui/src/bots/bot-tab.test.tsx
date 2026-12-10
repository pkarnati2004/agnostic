// @vitest-environment happy-dom
import type { BotEditRequest, BotRow, RunBotRequest } from "@agnostic/core";
import { DaemonApiError } from "@agnostic/core/browser";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { taskRow } from "../changes/changes-fixture";
import { bot, FILES, LINEAR } from "../settings/connection-fixture";
import { click, find, render } from "../test/render";
import { button, buttonWith, PROFILE, REPO, setValue, stubClient } from "../test/workspace-fixture";
import { BotTab } from "./bot-tab";

const DAILY: BotRow = bot("daily", ["linear"]);
const NOW = Date.parse("2026-12-10T09:00:00.000Z");

function draw(row: BotRow, client = stubClient()) {
  const on = { onOpenTask: vi.fn(), onStarted: vi.fn(), onSaved: vi.fn(), onRemoved: vi.fn() };
  const rendered = render(
    <BotTab
      bot={row}
      client={client}
      active
      profiles={[PROFILE]}
      repos={[REPO]}
      connections={[LINEAR, FILES]}
      tasks={[]}
      schedules={[]}
      onAddSchedule={vi.fn()}
      onSchedulesChanged={vi.fn()}
      now={NOW}
      {...on}
    />,
  );
  return { ...rendered, ...on };
}

const textarea = (container: HTMLElement) => find<HTMLTextAreaElement>(container, "textarea");
const save = () => button("Save");
const checkbox = (container: HTMLElement, name: string) =>
  [...container.querySelectorAll("label")]
    .find((label) => label.textContent?.startsWith(name))
    ?.querySelector("input") as HTMLInputElement;

describe("BotTab's form", () => {
  it("draws the row's values, with Save off until something changes", () => {
    const { container, unmount } = draw(DAILY);
    expect(textarea(container).value).toBe("Do the thing.");
    expect(find<HTMLInputElement>(container, "#bot-daily-max-running").value).toBe("2");
    expect(checkbox(container, "linear").checked).toBe(true);
    expect(checkbox(container, "files").checked).toBe(false);
    expect(save().disabled).toBe(true);
    unmount();
  });

  it("saves every field once, with the change in it, then tells the page", async () => {
    const editBot = vi.fn((_name: string, body: BotEditRequest) =>
      Promise.resolve({ bot: { ...DAILY, instructions: body.instructions } }),
    );
    const { container, onSaved, unmount } = draw(DAILY, stubClient({ editBot }));
    act(() => setValue(textarea(container), "Review the open PRs."));
    expect(save().disabled).toBe(false);
    await act(async () => click(save()));
    expect(editBot).toHaveBeenCalledTimes(1);
    expect(editBot).toHaveBeenCalledWith("daily", {
      profile: "recommended",
      connections: ["linear"],
      limits: DAILY.limits,
      instructions: "Review the open PRs.",
    });
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(save().disabled).toBe(true);
    unmount();
  });

  it("draws a refusal under the buttons and keeps the edit", async () => {
    const refusal = new DaemonApiError("bots/daily.md is not valid", {
      code: "bot-file-invalid",
      status: 400,
      hint: "Fix the `profile` key.",
    });
    const editBot = vi.fn(() => Promise.reject(refusal));
    const { container, onSaved, unmount } = draw(DAILY, stubClient({ editBot }));
    act(() => setValue(textarea(container), "Something else."));
    await act(async () => click(save()));
    expect(container.textContent).toContain("bots/daily.md is not valid");
    expect(container.textContent).toContain("Fix the profile key.");
    expect(textarea(container).value).toBe("Something else.");
    expect(onSaved).not.toHaveBeenCalled();
    unmount();
  });

  it("puts the row back on Revert", () => {
    const { container, unmount } = draw(DAILY);
    act(() => setValue(textarea(container), "Something else."));
    click(button("Revert"));
    expect(textarea(container).value).toBe("Do the thing.");
    expect(save().disabled).toBe(true);
    unmount();
  });

  it("offers a profile the list does not have as written", () => {
    const { unmount } = draw({ ...DAILY, profile: "codex" });
    expect(document.querySelector('[aria-label="Profile"]')?.textContent).toContain(
      "as written: codex",
    );
    unmount();
  });

  it("keeps a connection no row answers to checked, and says so", () => {
    const row = { ...bot("daily", ["linear", "jira"]), unknownConnections: ["jira"] };
    const { container, unmount } = draw(row);
    const jira = checkbox(container, "jira");
    expect(jira.checked).toBe(true);
    expect(jira.parentElement?.textContent).toContain("(no such connection)");
    expect(checkbox(container, "linear").parentElement?.textContent).not.toContain("no such");
    unmount();
  });
});

describe("BotTab while a save is out", () => {
  it("locks the fields until the daemon answers, so nothing typed is overwritten", async () => {
    let answer: (value: { bot: BotRow }) => void = () => undefined;
    const editBot = vi.fn(
      () =>
        new Promise<{ bot: BotRow }>((done) => {
          answer = done;
        }),
    );
    const { container, unmount } = draw(DAILY, stubClient({ editBot }));
    act(() => setValue(textarea(container), "Review the open PRs."));
    act(() => click(save()));
    // The fields sit in one fieldset; a disabled fieldset disables every control in it.
    const fields = textarea(container).closest("fieldset") as HTMLFieldSetElement;
    expect(fields.disabled).toBe(true);
    await act(async () => answer({ bot: { ...DAILY, instructions: "Review the open PRs." } }));
    expect(fields.disabled).toBe(false);
    unmount();
  });

  it("keeps an unknown connection in the list once unchecked, so it can be checked again", () => {
    const row = { ...bot("daily", ["linear", "jira"]), unknownConnections: ["jira"] };
    const { container, unmount } = draw(row);
    click(checkbox(container, "jira"));
    expect(checkbox(container, "jira").checked).toBe(false);
    click(checkbox(container, "jira"));
    expect(checkbox(container, "jira").checked).toBe(true);
    unmount();
  });
});

describe("BotTab's Run now", () => {
  const started = { task: taskRow({ id: "run9", origin: "bot", bot: "daily" }), attach: null };

  it("sends the typed prompt, then hands the page the task", async () => {
    const runBot = vi.fn((_name: string, _body: RunBotRequest) => Promise.resolve(started));
    const { container, onStarted, unmount } = draw(DAILY, stubClient({ runBot }));
    act(() => setValue(find(container, '[aria-label="Prompt for this run"]'), "review PRs"));
    await act(async () => click(buttonWith("Run now")));
    expect(runBot).toHaveBeenCalledWith("daily", { prompt: "review PRs" });
    expect(onStarted).toHaveBeenCalledWith(started.task);
    unmount();
  });

  it("sends no prompt when none is typed", async () => {
    const runBot = vi.fn((_name: string, _body: RunBotRequest) => Promise.resolve(started));
    const { unmount } = draw(DAILY, stubClient({ runBot }));
    await act(async () => click(buttonWith("Run now")));
    expect(runBot).toHaveBeenCalledWith("daily", {});
    unmount();
  });
});

describe("BotTab's Remove", () => {
  it("asks first, with what goes and what stays, then removes", async () => {
    const removeBot = vi.fn(() => Promise.resolve({ bot: DAILY }));
    const { container, onRemoved, unmount } = draw(DAILY, stubClient({ removeBot }));
    const trigger = find<HTMLElement>(container, '[aria-label="More for daily"]');
    act(() => {
      trigger.focus();
      trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    click(buttonOrItem("Remove bot…"));
    expect(document.body.textContent).toContain(
      'This deletes /m/bots/daily.md. Its runs and their results stay in the task list. A schedule for it stays and reads "problem: bot missing" until you remove it.',
    );
    expect(removeBot).not.toHaveBeenCalled();
    await act(async () => click(button("Remove bot")));
    expect(removeBot).toHaveBeenCalledWith("daily");
    expect(onRemoved).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("draws a file that does not parse as its problem, its path and Remove, with no form", () => {
    const broken = { ...DAILY, problem: "front matter is not valid" };
    const { container, unmount } = draw(broken);
    expect(container.textContent).toContain("front matter is not valid");
    expect(container.textContent).toContain("/m/bots/daily.md");
    expect(buttonOrItem("Remove bot…")).toBeDefined();
    expect(container.querySelector("textarea")).toBeNull();
    expect(container.textContent).not.toContain("Run now");
    unmount();
  });
});

function buttonOrItem(text: string): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>("button, [role='menuitem']")].find(
    (one) => one.textContent === text,
  );
  if (found === undefined) {
    throw new Error(`nothing reading "${text}"`);
  }
  return found;
}
