// @vitest-environment happy-dom
import type { BotEditRequest, BotRow } from "@agnostic/core";
import { DaemonApiError } from "@agnostic/core/browser";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { taskRow } from "../changes/changes-fixture";
import { bot, FILES, LINEAR } from "../settings/connection-fixture";
import { click, find, render } from "../test/render";
import { button, buttonWith, PROFILE, REPO, setValue, stubClient } from "../test/workspace-fixture";
import { BotTab } from "./bot-tab";

const DAILY: BotRow = bot("daily", ["linear"]);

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
      now={Date.parse("2026-12-10T09:00:00.000Z")}
      {...on}
    />,
  );
  return { ...rendered, ...on };
}

const textarea = (container: HTMLElement) => find<HTMLTextAreaElement>(container, "textarea");
const maxRunning = (container: HTMLElement) =>
  find<HTMLInputElement>(container, "#bot-daily-max-running");

describe("BotTab save", () => {
  it("draws a request-invalid refusal with its hint, and keeps the form", async () => {
    const refusal = new DaemonApiError("instructions must not be empty", {
      code: "request-invalid",
      status: 400,
      hint: "Write what the bot should do.",
    });
    const { container, onSaved, unmount } = draw(
      DAILY,
      stubClient({ editBot: () => Promise.reject(refusal) }),
    );
    act(() => setValue(textarea(container), "Edited."));
    await act(async () => click(button("Save")));
    expect(container.textContent).toContain("instructions must not be empty");
    expect(container.textContent).toContain("Write what the bot should do.");
    expect(textarea(container).value).toBe("Edited.");
    expect(button("Save").disabled).toBe(false);
    expect(onSaved).not.toHaveBeenCalled();
    unmount();
  });

  it("sends a second click once, while the first save is still pending", async () => {
    const editBot = vi.fn((_name: string, _body: BotEditRequest) => new Promise<never>(() => {}));
    const { container, unmount } = draw(DAILY, stubClient({ editBot }));
    act(() => setValue(textarea(container), "Edited."));
    await act(async () => click(button("Save")));
    await act(async () => click(button("Save")));
    expect(editBot).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("disables Save and names the problem for a Max running that is not a number", () => {
    const { container, unmount } = draw(DAILY);
    act(() => setValue(maxRunning(container), "x"));
    expect(button("Save").disabled).toBe(true);
    expect(container.textContent).toContain("Max running must be a whole number");
    unmount();
  });

  it("disables Save for blank instructions", () => {
    const { container, unmount } = draw(DAILY);
    act(() => setValue(textarea(container), " \n "));
    expect(button("Save").disabled).toBe(true);
    unmount();
  });

  it("clears every edited field on Revert and sends nothing", () => {
    const editBot = vi.fn();
    const { container, unmount } = draw(DAILY, stubClient({ editBot }));
    act(() => setValue(textarea(container), "Edited."));
    act(() => setValue(maxRunning(container), "7"));
    click(button("Revert"));
    expect(textarea(container).value).toBe("Do the thing.");
    expect(maxRunning(container).value).toBe("2");
    expect(button("Revert").disabled).toBe(true);
    expect(editBot).not.toHaveBeenCalled();
    unmount();
  });
});

describe("BotTab Run now", () => {
  const started = { task: taskRow({ id: "run9", origin: "bot", bot: "daily" }), attach: null };

  it("stays open after a start, with the prompt cleared", async () => {
    const { container, onStarted, onSaved, onRemoved, unmount } = draw(
      DAILY,
      stubClient({ runBot: () => Promise.resolve(started) }),
    );
    const prompt = find<HTMLInputElement>(container, '[aria-label="Prompt for this run"]');
    act(() => setValue(prompt, "go"));
    await act(async () => click(buttonWith("Run now")));
    expect(onStarted).toHaveBeenCalledTimes(1);
    expect(onSaved).not.toHaveBeenCalled();
    expect(onRemoved).not.toHaveBeenCalled();
    expect(container.querySelector("h2")?.textContent).toBe("daily");
    expect(prompt.value).toBe("");
    unmount();
  });

  it("draws a refusal and does not hand the page a task", async () => {
    const refusal = new DaemonApiError("daily is at its limit", {
      code: "bot-limit-reached",
      status: 409,
    });
    const { container, onStarted, unmount } = draw(
      DAILY,
      stubClient({ runBot: () => Promise.reject(refusal) }),
    );
    await act(async () => click(buttonWith("Run now")));
    expect(container.textContent).toContain("daily is at its limit");
    expect(onStarted).not.toHaveBeenCalled();
    expect(buttonWith("Run now").disabled).toBe(false);
    unmount();
  });
});

describe("BotTab Remove", () => {
  it("sends nothing on Cancel", async () => {
    const removeBot = vi.fn();
    const { container, onRemoved, unmount } = draw(DAILY, stubClient({ removeBot }));
    const trigger = find<HTMLElement>(container, '[aria-label="More for daily"]');
    act(() => {
      trigger.focus();
      trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    const item = [...document.querySelectorAll<HTMLElement>("[role='menuitem']")].find(
      (one) => one.textContent === "Remove bot…",
    );
    click(item as HTMLElement);
    await act(async () => click(button("Cancel")));
    expect(removeBot).not.toHaveBeenCalled();
    expect(onRemoved).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain("Remove daily?");
    unmount();
  });
});

describe("what the bot tab never draws", () => {
  it("shows connections by name, with no header, env or literal value", () => {
    const row = bot("daily", ["linear", "files"]);
    const { container, unmount } = draw(row);
    const text = document.body.textContent ?? "";
    for (const secret of [
      "Authorization",
      "LINEAR",
      "/srv/literal-root",
      "ROOT",
      "mcp.linear.app",
    ]) {
      expect(text).not.toContain(secret);
    }
    expect(container.textContent).toContain("linear");
    expect(container.textContent).toContain("files");
    unmount();
  });
});
