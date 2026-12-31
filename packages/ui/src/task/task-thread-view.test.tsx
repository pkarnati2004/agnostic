// @vitest-environment happy-dom

import type { TaskStepsResponse } from "@agnostic/core";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { taskRow } from "../changes/changes-fixture";
import { DiffView } from "../diff/diff-view";
import { click, render } from "../test/render";
import { stubClient } from "../test/workspace-fixture";
import { TaskThreadView } from "./task-thread-view";

const SAMPLE_STEPS: TaskStepsResponse = {
  taskId: "t1",
  prompt: "Fix the retry timeout in client.ts",
  supported: true,
  result: null,
  steps: [
    {
      id: "s1",
      kind: "read",
      title: "Read",
      detail: "src/client.ts",
      note: null,
      at: "2026-12-30T10:00:00.000Z",
    },
    {
      id: "s2",
      kind: "edited",
      title: "Edited",
      detail: "src/client.ts",
      note: null,
      at: "2026-12-30T10:00:10.000Z",
    },
    {
      id: "s3",
      kind: "assistant",
      title: "Agent",
      detail: "Updated the backoff cap to 30 seconds. Should I add a regression test?",
      note: null,
      at: "2026-12-30T10:00:20.000Z",
    },
  ],
};

describe("TaskThreadView", () => {
  it("renders prompt, collapsible steps, waiting banner, and sends follow-up messages", async () => {
    const sent: { id: string; text: string }[] = [];
    const onRefresh = vi.fn();
    const onOpenTerminal = vi.fn();
    const task = taskRow({ id: "t1", status: "waiting" });
    const client = stubClient({
      sendTaskMessage: (id, body) => {
        sent.push({ id, text: body.text ?? "" });
        return Promise.resolve({ task, via: "live" });
      },
    });

    const { container, unmount } = render(
      <TaskThreadView
        task={task}
        data={SAMPLE_STEPS}
        client={client}
        onRefresh={onRefresh}
        onOpenTerminal={onOpenTerminal}
      />,
    );

    expect(container.textContent).toContain("Fix the retry timeout in client.ts");
    expect(container.textContent).toContain("Worked · 2 steps");
    expect(container.textContent).toContain("Waiting on you");

    const toggleSteps = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Worked · 2 steps"),
    ) as HTMLButtonElement;
    click(toggleSteps);
    expect(container.textContent).toContain("src/client.ts");

    const openTermBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Open terminal"),
    ) as HTMLButtonElement;
    click(openTermBtn);
    expect(onOpenTerminal).toHaveBeenCalledTimes(1);

    const input = container.querySelector('[aria-label="Reply to agent"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    act(() => {
      setter?.call(input, "Yes, please add the regression test");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const sendBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Send",
    ) as HTMLButtonElement;
    await act(async () => {
      sendBtn.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(sent).toEqual([{ id: "t1", text: "Yes, please add the regression test" }]);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("renders interactive TUI prompt choices and sends the selected key to tmux", async () => {
    const keys: string[] = [];
    const onRefresh = vi.fn();
    const task = taskRow({ id: "t2", status: "running" });
    const client = stubClient({
      sendTaskMessage: (_id, body) => {
        if (body.key !== undefined) {
          keys.push(body.key);
        }
        return Promise.resolve({ task, via: "live" });
      },
    });
    const data: TaskStepsResponse = {
      ...SAMPLE_STEPS,
      pendingPrompt: {
        title: "Hooks need review",
        body: "5 hooks are new or changed.",
        choices: [
          { key: "1", label: "1. Review hooks" },
          { key: "2", label: "2. Trust all and continue" },
        ],
      },
    };
    const { container, unmount } = render(
      <TaskThreadView
        task={task}
        data={data}
        client={client}
        onRefresh={onRefresh}
        onOpenTerminal={vi.fn()}
      />,
    );
    expect(container.textContent).toContain("Hooks need review");
    const trustBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("2. Trust all and continue"),
    ) as HTMLButtonElement;
    await act(async () => {
      trustBtn.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(keys).toEqual(["2"]);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    unmount();
  });
});

describe("DiffView line comments", () => {
  it("opens an inline comment box on + and invokes onCommentLine with file:line", () => {
    const onCommentLine = vi.fn();
    const patch = [
      "--- a/src/a.ts",
      "+++ b/src/a.ts",
      "@@ -1,2 +1,2 @@",
      " const x = 1;",
      "+const y = 2;",
    ].join("\n");
    const { container, unmount } = render(
      <DiffView patch={patch} path="src/a.ts" onCommentLine={onCommentLine} />,
    );
    const buttons = container.querySelectorAll('[aria-label="Comment on line"]');
    expect(buttons.length).toBeGreaterThan(0);
    click(buttons[1] as HTMLButtonElement);

    const input = container.querySelector('[aria-label="Line comment"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    act(() => {
      setter?.call(input, "Use a named constant here");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const form = input.closest("form") as HTMLFormElement;
    act(() => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(onCommentLine).toHaveBeenCalledWith("src/a.ts:2", "Use a named constant here");
    unmount();
  });
});
