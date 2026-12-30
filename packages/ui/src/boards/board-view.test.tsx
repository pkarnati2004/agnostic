// @vitest-environment happy-dom

import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { taskRow } from "../changes/changes-fixture";
import { click, render } from "../test/render";
import { BoardView } from "./board-view";

const BOARD_MD = [
  "# Petal Board",
  "",
  "## Backlog",
  "- [ ] Refactor auth flow <!-- task:t1 pr:#18 -->",
  "",
  "## In Progress",
  "",
].join("\n");

describe("BoardView", () => {
  it("renders columns, moves cards across lanes, and opens card details", () => {
    const saved: string[] = [];
    const onStartTask = vi.fn();
    const task = taskRow({ id: "t1", status: "running", title: "Auth flow" });
    const { container, unmount } = render(
      <BoardView
        markdown={BOARD_MD}
        path="projects/petal/board.md"
        tasks={[task]}
        onSave={(md) => saved.push(md)}
        onStartTask={onStartTask}
      />,
    );

    expect(container.textContent).toContain("Petal Board");
    expect(container.textContent).toContain("Refactor auth flow");
    expect(container.textContent).toContain("#18");

    const moveRight = container.querySelector(
      '[aria-label="Move card right"]',
    ) as HTMLButtonElement;
    click(moveRight);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toContain("## In Progress\n- [ ] Refactor auth flow <!-- task:t1 pr:#18 -->");

    const cardBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Refactor auth flow"),
    ) as HTMLButtonElement;
    click(cardBtn);
    expect(container.textContent).toContain("Card details");

    const startBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Start task"),
    ) as HTMLButtonElement;
    click(startBtn);
    expect(onStartTask).toHaveBeenCalledWith("Refactor auth flow");

    const addBtn = container.querySelector(
      '[aria-label="Add card to Backlog"]',
    ) as HTMLButtonElement;
    click(addBtn);
    const input = container.querySelector('[aria-label="New card title"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    act(() => {
      setter?.call(input, "Add dark mode polish");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const form = input.closest("form") as HTMLFormElement;
    act(() => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(saved[1]).toContain("- [ ] Add dark mode polish");
    unmount();
  });
});
