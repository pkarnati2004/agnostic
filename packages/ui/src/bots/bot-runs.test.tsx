// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { botRun } from "../run/run-fixture";
import { click, find, render } from "../test/render";
import { BotRuns } from "./bot-runs";

const NOW = Date.parse("2026-12-10T12:00:00.000Z");

/** Twelve runs, one an hour from 00:00, each finished; every third one failed. */
const RUNS = Array.from({ length: 12 }, (_, hour) => {
  const at = `2026-12-10T${String(hour).padStart(2, "0")}:00:00.000Z`;
  return botRun({
    id: `run${hour}`,
    title: `run at ${hour}`,
    status: hour % 3 === 0 ? "failed" : "done",
    createdAt: at,
    updatedAt: at,
  });
});

describe("BotRuns", () => {
  it("lists the ten newest, newest first, in the queue's words", () => {
    const { container, unmount } = render(<BotRuns runs={RUNS} now={NOW} onOpen={vi.fn()} />);
    const rows = [...container.querySelectorAll("[data-run]")];
    expect(rows.map((row) => row.getAttribute("data-run"))).toEqual([
      "run11",
      "run10",
      "run9",
      "run8",
      "run7",
      "run6",
      "run5",
      "run4",
      "run3",
      "run2",
    ]);
    expect(rows[0]?.textContent).toContain("result ready");
    expect(rows[2]?.textContent).toContain("run failed");
    unmount();
  });

  it("opens a run's tab from its row", () => {
    const onOpen = vi.fn();
    const { container, unmount } = render(<BotRuns runs={RUNS} now={NOW} onOpen={onOpen} />);
    click(find(container, '[data-run="run5"]'));
    expect(onOpen).toHaveBeenCalledWith("run5");
    unmount();
  });

  it("says so when the bot has never run", () => {
    const { container, unmount } = render(<BotRuns runs={[]} now={NOW} onOpen={vi.fn()} />);
    expect(container.textContent).toBe("No runs yet.");
    unmount();
  });
});
