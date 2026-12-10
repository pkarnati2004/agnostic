// @vitest-environment happy-dom

import type { TaskSession } from "@agnostic/core";
import { expect, it, vi } from "vitest";
import { taskRow } from "../changes/changes-fixture";
import { botRun } from "../run/run-fixture";
import { render } from "../test/render";
import { stubClient } from "../test/workspace-fixture";
import { TaskTabs } from "./task-tabs";

// TerminalView owns a real xterm terminal and a tmux socket, neither of which happy-dom can run;
// a marker with the same `data-view` stands in for it.
vi.mock("../terminal/terminal-view", () => ({
  TerminalView: (props: { task: { id: string } }) => (
    <div data-view="terminal" data-task={props.task.id} />
  ),
}));

const HANDLE: TaskSession = {
  harness: "claude-code",
  sessionId: null,
  tmuxSession: "agn-run2",
  tmuxSocket: "agn",
  launchId: "l1",
  pid: null,
  cwd: "/tmp/work",
  lastSeenAt: "2026-12-10T08:00:00.000Z",
};

it("draws the run view for an unattended run and a terminal for every other task", () => {
  const unattended = botRun({ id: "run1", status: "running" });
  const attached = botRun({ id: "run2", status: "running", session: HANDLE });
  const coding = taskRow({ id: "task1" });
  const client = stubClient({ runResult: () => new Promise(() => undefined) });
  const { container, unmount } = render(
    <TaskTabs
      activeId="run1"
      tasks={[unattended, attached, coding]}
      token="t"
      client={client}
      resumed={null}
      notices={{}}
      onResume={() => Promise.resolve()}
      onHandoff={() => undefined}
    />,
  );
  const views = [...container.querySelectorAll("[data-view]")].map(
    (one) => one.getAttribute("data-view") ?? "",
  );
  expect(views).toEqual(["run", "terminal", "terminal"]);
  expect(container.querySelector("[data-task='run1']")).toBeNull();
  unmount();
});

it("switches a run to the terminal once the task gains a tmux handle", () => {
  const client = stubClient({ runResult: () => new Promise(() => undefined) });
  const props = {
    activeId: "run1",
    token: "t",
    client,
    resumed: null,
    notices: {},
    onResume: () => Promise.resolve(),
    onHandoff: () => undefined,
  };
  const before = botRun({ id: "run1", status: "waiting" });
  const { container, update, unmount } = render(<TaskTabs {...props} tasks={[before]} />);
  expect(container.querySelector("[data-view='run']")).not.toBeNull();
  update(<TaskTabs {...props} tasks={[{ ...before, session: HANDLE }]} />);
  expect(container.querySelector("[data-view='run']")).toBeNull();
  expect(container.querySelector("[data-view='terminal'][data-task='run1']")).not.toBeNull();
  unmount();
});
