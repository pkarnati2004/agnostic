// @vitest-environment happy-dom
import type { QueueRow } from "@agnostic/core";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { taskRow } from "../changes/changes-fixture";
import { click, find, render } from "../test/render";
import { NeedsYou } from "./needs-you";

const NOW = Date.parse("2026-09-20T10:04:00.000Z");

const REPO_NAMES = new Map([
  ["repo1", "petal"],
  ["repo2", "katha"],
]);

const ASKED_4M: QueueRow = {
  kind: "question",
  task: taskRow({
    id: "task1",
    title: "Add the invite links",
    status: "waiting",
    updatedAt: "2026-09-20T10:00:00.000Z",
  }),
};

const ASKED_12M: QueueRow = {
  kind: "question",
  task: {
    ...taskRow({ id: "task2", title: "Port the parser", status: "waiting" }),
    repoId: "repo2",
    updatedAt: "2026-09-20T09:52:00.000Z",
  },
};

const BOT = { origin: "bot" as const, bot: "triage", updatedAt: "2026-09-20T10:01:00.000Z" };

const BLOCKED: QueueRow = {
  kind: "blocked",
  task: taskRow({ id: "run1", title: "Triage issues", status: "waiting", ...BOT }),
  needed: ["Bash", "Write"],
};

const READY: QueueRow = {
  kind: "result",
  task: taskRow({ id: "run2", title: "Summarise PRs", status: "done", ...BOT }),
  failure: null,
  hasResult: true,
};

const FAILED: QueueRow = {
  kind: "result",
  task: taskRow({ id: "run3", title: "Weekly notes", status: "failed", ...BOT }),
  failure: "timeout",
  hasResult: false,
};

function strip(rows: QueueRow[], onSelect = vi.fn()) {
  return {
    onSelect,
    ...render(
      <NeedsYou
        rows={rows}
        repoNames={REPO_NAMES}
        selectedId={null}
        now={NOW}
        onSelect={onSelect}
      />,
    ),
  };
}

function titles(container: HTMLElement): (string | null)[] {
  return Array.from(container.querySelectorAll("button")).map((row) => row.getAttribute("title"));
}

function row(container: HTMLElement, index: number): HTMLButtonElement {
  const found = container.querySelectorAll("button")[index];
  if (found === undefined) {
    throw new Error(`no row ${index}`);
  }
  return found;
}

describe("NeedsYou", () => {
  it("lists what is waiting, with how long each has waited", () => {
    const { container, unmount } = strip([ASKED_4M, ASKED_12M]);
    expect(container.querySelectorAll("button").length).toBe(2);
    expect(row(container, 0).textContent).toContain("Add the invite links");
    expect(row(container, 0).textContent).toContain("4m");
    expect(row(container, 1).textContent).toContain("12m");
    unmount();
  });

  it("draws a question as it always has: the halo, the title and the time, no second line", () => {
    const { container, unmount } = strip([ASKED_4M]);
    expect(find(row(container, 0), "[data-status]").getAttribute("data-status")).toBe("waiting");
    expect(row(container, 0).textContent).toBe("Add the invite links4m");
    unmount();
  });

  it("counts them beside the heading", () => {
    const { container, unmount } = strip([ASKED_4M, BLOCKED, READY]);
    expect(find(container, '[data-slot="badge"]').textContent).toBe("3");
    unmount();
  });

  // The repo is in the title rather than the row: a question is about the task, not where it is.
  it("names the repo in the row's tooltip", () => {
    const { container, unmount } = strip([ASKED_4M, ASKED_12M]);
    expect(titles(container)).toEqual(["Add the invite links · petal", "Port the parser · katha"]);
    unmount();
  });

  it("names the tools a blocked run was refused under its title, with the halo", () => {
    const { container, unmount } = strip([BLOCKED]);
    expect(find(row(container, 0), "[data-status]").getAttribute("data-status")).toBe("waiting");
    expect(row(container, 0).textContent).toContain("needs Bash, Write");
    unmount();
  });

  it("draws a finished run with the done glyph and says its result is ready", () => {
    const { container, unmount } = strip([READY]);
    expect(find(row(container, 0), "[data-status]").getAttribute("data-status")).toBe("done");
    expect(row(container, 0).textContent).toContain("result ready");
    unmount();
  });

  it("says a failed run failed, in the failed tone", () => {
    const { container, unmount } = strip([FAILED]);
    expect(find(row(container, 0), "[data-status]").getAttribute("data-status")).toBe("failed");
    const line = Array.from(row(container, 0).querySelectorAll("span")).find(
      (span) => span.textContent === "run failed",
    );
    expect(line?.className).toContain("text-[var(--status-failed)]");
    unmount();
  });

  it("opens the task it was clicked on, whatever kind of row it is", () => {
    const { container, onSelect, unmount } = strip([ASKED_4M, BLOCKED, READY]);
    click(row(container, 0));
    click(row(container, 2));
    expect(onSelect.mock.calls).toEqual([["task1"], ["run2"]]);
    unmount();
  });

  it("draws nothing at all while nothing needs you", () => {
    const { container, unmount } = strip([]);
    expect(container.textContent).toBe("");
    unmount();
  });

  it("is one button per row, so Enter and Space open it from the keyboard", () => {
    const { container, onSelect, unmount } = strip([ASKED_4M]);
    const button = row(container, 0);
    expect(button.tagName).toBe("BUTTON");
    expect(button.getAttribute("type")).toBe("button");
    button.focus();
    expect(document.activeElement).toBe(button);
    // A browser turns Enter on a focused button into a click; happy-dom does not, so send it.
    act(() => {
      button.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      button.click();
    });
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("task1");
    unmount();
  });

  it("falls back to a placeholder for a repo the page does not know", () => {
    const { container, unmount } = strip([
      { ...ASKED_4M, task: { ...ASKED_4M.task, repoId: "gone" } },
    ]);
    expect(titles(container)).toEqual(["Add the invite links · unknown repo"]);
    unmount();
  });
});
