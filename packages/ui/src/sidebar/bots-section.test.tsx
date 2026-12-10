// @vitest-environment happy-dom
import type { BotRow, ScheduleRow } from "@agnostic/core";
import { DaemonApiError } from "@agnostic/core/browser";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../components/tooltip";
import { bot } from "../settings/connection-fixture";
import { click, find, render } from "../test/render";
import { BotsSection } from "./bots-section";

const DAILY: BotRow = { ...bot("daily", []), openRuns: 1 };
const BROKEN: BotRow = { ...bot("triage", []), problem: "front matter is not valid" };

function schedule(id: string, trigger: ScheduleRow["trigger"]): ScheduleRow {
  return {
    id,
    bot: "weekly",
    trigger,
    enabled: true,
    catchUp: false,
    repoId: null,
    prompt: null,
    lastRunAt: null,
    lastTaskId: null,
    nextRunAt: null,
    createdAt: "2026-12-10T08:00:00.000Z",
    updatedAt: "2026-12-10T08:00:00.000Z",
    problem: null,
  };
}

const ALL_DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

function section(props: Partial<Parameters<typeof BotsSection>[0]> = {}) {
  const on = {
    onSelect: vi.fn(),
    onNewBot: vi.fn(),
    onSchedules: vi.fn(),
    onMemory: vi.fn(),
    onSettings: vi.fn(),
  };
  const rendered = render(
    <TooltipProvider>
      <BotsSection
        bots={[DAILY, BROKEN]}
        error={null}
        selected={null}
        schedules={[]}
        {...on}
        {...props}
      />
    </TooltipProvider>,
  );
  return { ...rendered, ...on };
}

function row(container: HTMLElement, name: string): HTMLElement {
  return find<HTMLElement>(container, `[data-bot="${name}"]`);
}

describe("BotsSection", () => {
  it("draws the heading with the count and one row per bot, in the order given", () => {
    const { container, unmount } = section();
    expect(find(container, "h2").textContent).toBe("Bots");
    expect(container.textContent).toContain("Bots2");
    const names = [...container.querySelectorAll("[data-bot]")].map((one) => one.textContent);
    expect(names[0]).toContain("daily");
    expect(names[1]).toContain("triage");
    unmount();
  });

  it("gives a bad row its problem in the failed tone, and a busy one its run count", () => {
    const { container, unmount } = section();
    const problem = [...row(container, "triage").querySelectorAll("span")].find(
      (one) => one.textContent === "front matter is not valid",
    );
    expect(problem?.className).toContain("--status-failed");
    expect(row(container, "daily").textContent).toContain("1 running");
    unmount();
  });

  it("names the schedules of an idle bot, else its profile", () => {
    const weekly = bot("weekly", []);
    const { container, unmount } = section({
      bots: [weekly, bot("plain", [])],
      schedules: [
        schedule("s1", { kind: "daily", time: "08:30", weekdays: [...ALL_DAYS] }),
        schedule("s2", { kind: "every", everyMs: 3_600_000 }),
      ],
    });
    expect(row(container, "weekly").textContent).toContain("daily 08:30, every 1h");
    expect(row(container, "plain").textContent).toContain("recommended");
    unmount();
  });

  it("opens a bot from its row, and marks the selected one", () => {
    const { container, onSelect, unmount } = section({ selected: "daily" });
    expect(row(container, "daily").getAttribute("data-selected")).toBe("true");
    click(row(container, "daily"));
    expect(onSelect).toHaveBeenCalledWith("daily");
    unmount();
  });

  it("sends a machine with no memory folder to Settings", () => {
    const error = new DaemonApiError("no memory folder", { code: "memory-not-set", status: 409 });
    const { container, onSettings, unmount } = section({ bots: [], error });
    const button = [...container.querySelectorAll("button")].find(
      (one) => one.textContent === "Set up a memory folder to add bots",
    );
    expect(button).toBeDefined();
    expect(container.textContent).not.toContain("No bots yet");
    click(button as HTMLElement);
    expect(onSettings).toHaveBeenCalledWith("memory");
    unmount();
  });

  it("offers New bot from an empty list", () => {
    const { container, onNewBot, unmount } = section({ bots: [] });
    const button = [...container.querySelectorAll("button")].find(
      (one) => one.textContent === "No bots yet",
    );
    click(button as HTMLElement);
    expect(onNewBot).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("draws the heading before the first answer, and its icons open New bot and Schedules", () => {
    const { container, onNewBot, onSchedules, unmount } = section({ bots: null });
    expect(find(container, "h2").textContent).toBe("Bots");
    click(find(container, '[aria-label="New bot"]'));
    click(find(container, '[aria-label="Schedules"]'));
    expect(onNewBot).toHaveBeenCalledTimes(1);
    expect(onSchedules).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("opens the Memory tab from the third heading icon, after Schedules", () => {
    const { container, onMemory, onNewBot, onSchedules, unmount } = section({ bots: null });
    const heading = find(container, "h2").parentElement as HTMLElement;
    const labels = [...heading.querySelectorAll("[aria-label]")].map((one) =>
      one.getAttribute("aria-label"),
    );
    expect(labels).toEqual(["New bot", "Schedules", "Memory"]);
    click(find(container, '[aria-label="Memory"]'));
    expect(onMemory).toHaveBeenCalledTimes(1);
    expect(onNewBot).not.toHaveBeenCalled();
    expect(onSchedules).not.toHaveBeenCalled();
    unmount();
  });
});

describe("BotsSection read failures", () => {
  it("draws a /bots failure other than memory-not-set in the daemon's words", () => {
    const error = new DaemonApiError("bots/ could not be read", {
      code: "bots-unreadable",
      status: 500,
    });
    const { container, unmount } = section({ bots: null, error });
    expect(container.textContent).toContain("bots/ could not be read");
    unmount();
  });

  it("draws no count for an empty list", () => {
    const { container, unmount } = section({ bots: [] });
    expect(container.textContent).not.toContain("Bots0");
    unmount();
  });
});
