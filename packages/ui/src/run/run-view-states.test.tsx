// @vitest-environment happy-dom

import type { RunResultResponse, TaskListRow } from "@agnostic/core";
import { DaemonApiError } from "@agnostic/core/browser";
import { act } from "react";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { type Rendered, render } from "../test/render";
import { stubClient } from "../test/workspace-fixture";
import { botRun, runAnswer, runRecord } from "./run-fixture";
import { RunView } from "./run-view";

vi.stubEnv("TZ", "America/New_York");
afterAll(() => vi.unstubAllEnvs());

let view: Rendered | null = null;
afterEach(() => view?.unmount());

async function show(
  task: TaskListRow,
  answer: RunResultResponse,
  failure: Parameters<typeof RunView>[0]["failure"] = null,
): Promise<HTMLElement> {
  const client = stubClient({ runResult: () => Promise.resolve(answer) });
  view = render(
    <RunView
      task={task}
      client={client}
      active
      failure={failure}
      onResume={() => Promise.resolve()}
    />,
  );
  await act(async () => {
    await Promise.resolve();
  });
  return view.container;
}

const buttons = (container: HTMLElement) =>
  [...container.querySelectorAll("button")].map((one) => one.textContent ?? "");

it("shows only the starting notice when there is no run.json yet", async () => {
  const task = botRun({ status: "running" });
  const container = await show(task, runAnswer(task, null, null));
  expect(container.textContent).toContain("Starting…");
  expect(container.textContent).not.toContain("Result");
  expect(container.textContent).not.toContain("Run record");
  expect(container.querySelector("dl")).toBeNull();
  expect(container.querySelector("[data-result]")).toBeNull();
});

it("lists both refused tools of a waiting run and offers Open as a session", async () => {
  const task = botRun({ status: "waiting" });
  const record = runRecord({ status: "waiting", needed: ["Bash", "Write"], endedAt: null });
  const container = await show(task, runAnswer(task, record, null));
  expect(container.textContent).toContain("Stopped on a refused tool: Bash, Write");
  expect([...container.querySelectorAll("dd")][1]?.textContent).toBe("Bash, Write");
  expect(buttons(container)).toContain("Open as a session");
});

it("offers no Open as a session for a done run", async () => {
  const task = botRun({ status: "done" });
  const container = await show(task, runAnswer(task, runRecord(), "ok"));
  expect(buttons(container)).not.toContain("Open as a session");
  expect(buttons(container)).toContain("Refresh");
});

it("draws the overlay notice of a failed resume, and not one raised elsewhere", async () => {
  const task = botRun({ status: "waiting" });
  const record = runRecord({ status: "waiting", needed: ["Bash"], endedAt: null });
  const error = new DaemonApiError("tmux is not installed", { code: "tmux-missing", status: 500 });
  const overlay = { action: "resume", host: "overlay", error, at: 0 } as const;
  const shown = await show(task, runAnswer(task, record, null), overlay);
  expect(shown.querySelector("[role='alert']")?.textContent).toContain(
    "Resume failed for daily: tmux is not installed",
  );
  view?.unmount();
  const header = { ...overlay, host: "header" } as const;
  const hidden = await show(task, runAnswer(task, record, null), header);
  expect(hidden.textContent).not.toContain("tmux is not installed");
});

it("says why a failed run has no result, with the failure", async () => {
  const task = botRun({ status: "failed" });
  const record = runRecord({ status: "failed", failure: "exit", exitCode: 2 });
  const container = await show(task, runAnswer(task, record, null));
  expect(container.textContent).toContain("No result.md: the run ended failed (exit)");
  expect(container.querySelector("[data-result]")).toBeNull();
  expect(container.textContent).toContain("Failed: exit at 2026-12-10 03:05");
});
