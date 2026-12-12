// @vitest-environment happy-dom

import type { QueueRow, TaskResponse } from "@agnostic/core";
import { createElement } from "react";
import { expect, it, vi } from "vitest";
import { taskRow } from "../changes/changes-fixture";
import { render } from "../test/render";
import { stubClient } from "../test/workspace-fixture";
import { useReadOnOpen } from "./use-queue";

const BOT = { origin: "bot" as const, bot: "triage" };
const RESULT_TASK = taskRow({ id: "run1", status: "done", ...BOT });

const RESULT: QueueRow = { kind: "result", task: RESULT_TASK, failure: null, hasResult: true };
const BLOCKED: QueueRow = {
  kind: "blocked",
  task: taskRow({ id: "run2", status: "waiting", ...BOT }),
  needed: ["Bash"],
};
const QUESTION: QueueRow = { kind: "question", task: taskRow({ id: "t1", status: "waiting" }) };

/** The page's wiring with the tabs left out: the queue's rows and the task in front. */
function host(
  rows: QueueRow[],
  markRead = vi.fn(() => Promise.resolve<TaskResponse>({ task: RESULT_TASK })),
) {
  const client = stubClient({ markRead });
  function Host({ rows, selected }: { rows: QueueRow[]; selected: string | null }) {
    useReadOnOpen(client, rows, selected);
    return null;
  }
  const rendered = render(createElement(Host, { rows, selected: null }));
  const select = (selected: string | null, next: QueueRow[] = rows) =>
    rendered.update(createElement(Host, { rows: next, selected }));
  return { markRead, select, unmount: rendered.unmount };
}

it("marks a finished run read when its task comes to the front, once", () => {
  const { markRead, select, unmount } = host([QUESTION, BLOCKED, RESULT]);
  select("run1");
  expect(markRead).toHaveBeenCalledExactlyOnceWith("run1");
  select("t1");
  select("run1");
  expect(markRead).toHaveBeenCalledOnce();
  unmount();
});

it("marks nothing for a blocked run or a question", () => {
  const { markRead, select, unmount } = host([QUESTION, BLOCKED, RESULT]);
  select("run2");
  select("t1");
  expect(markRead).not.toHaveBeenCalled();
  unmount();
});

it("marks nothing for a task that is not in the queue, and nothing with no tab in front", () => {
  const { markRead, select, unmount } = host([RESULT]);
  select("task9");
  select(null);
  expect(markRead).not.toHaveBeenCalled();
  unmount();
});

it("marks the same run again once it has finished again", () => {
  const { markRead, select, unmount } = host([RESULT]);
  select("run1");
  const again: QueueRow = {
    ...RESULT,
    task: { ...RESULT_TASK, updatedAt: "2026-09-21T08:00:00.000Z" },
  };
  select("run1", [again]);
  expect(markRead).toHaveBeenCalledTimes(2);
  unmount();
});

it("marks a run that joins the queue while its tab is already in front", () => {
  const { markRead, select, unmount } = host([]);
  select("run1", []);
  expect(markRead).not.toHaveBeenCalled();
  select("run1", [RESULT]);
  expect(markRead).toHaveBeenCalledOnce();
  unmount();
});

// Vitest fails the run on an unhandled rejection, so a passing test is also the proof it was caught.
it("logs a refused mark, and does not try the same finish again", async () => {
  const markRead = vi.fn(() => Promise.reject<TaskResponse>(new Error("run-not-finished")));
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const view = host([RESULT], markRead);
  view.select("run1");
  await new Promise((resolve) => setTimeout(resolve, 0));
  view.select("t1");
  view.select("run1");
  expect(markRead).toHaveBeenCalledOnce();
  expect(warn).toHaveBeenCalledOnce();
  expect(warn.mock.calls[0]?.slice(0, 2)).toEqual(["could not mark run read", "run1"]);
  warn.mockRestore();
  view.unmount();
});
