// @vitest-environment happy-dom

import type { RunResultResponse, TaskListRow } from "@agnostic/core";
import { DaemonApiError } from "@agnostic/core/browser";
import { act } from "react";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { click, find, type Rendered, render } from "../test/render";
import { button, stubClient } from "../test/workspace-fixture";
import { botRun, runAnswer, runRecord } from "./run-fixture";
import { RunView } from "./run-view";

vi.stubEnv("TZ", "America/New_York");
afterAll(() => vi.unstubAllEnvs());

let view: Rendered | null = null;
afterEach(() => view?.unmount());

const settle = () =>
  act(async () => {
    await Promise.resolve();
  });

async function show(
  task: TaskListRow,
  read: () => Promise<RunResultResponse>,
  onResume: () => Promise<void> = () => Promise.resolve(),
): Promise<HTMLElement> {
  const client = stubClient({ runResult: read });
  view = render(<RunView task={task} client={client} active failure={null} onResume={onResume} />);
  await settle();
  return view.container;
}

function text(container: HTMLElement): string {
  return container.textContent ?? "";
}

describe("RunView", () => {
  it("draws a finished run's time, its result as written and its record", async () => {
    const task = botRun({ status: "done" });
    const result = "# Done\n\nTwo PRs.";
    const container = await show(task, () =>
      Promise.resolve(runAnswer(task, runRecord({ sessionId: null }), result)),
    );
    expect(text(container)).toContain("Finished 2026-12-10 03:05");
    // A <section> with a name is a region to assistive technology.
    const body = find<HTMLElement>(container, "section[aria-label='Result']");
    expect(body.textContent).toBe(result);
    expect(body.tabIndex).toBe(0);
    expect(body.className).toContain("whitespace-pre-wrap");
    const rows = [...container.querySelectorAll("dt")].map((one) => one.textContent);
    expect(rows).toEqual([
      "status",
      "needed",
      "failure",
      "exitCode",
      "sessionId",
      "startedAt",
      "endedAt",
    ]);
    const values = [...container.querySelectorAll("dd")].map((one) => one.textContent);
    expect(values).toEqual(["done", "-", "-", "0", "-", "2026-12-10 03:00", "2026-12-10 03:05"]);
    expect(container.textContent).not.toContain("Open as a session");
  });

  it("offers Open as a session for a blocked run, once while it is pending", async () => {
    const task = botRun({ status: "waiting" });
    const record = runRecord({ status: "waiting", needed: ["Bash", "Write"], endedAt: null });
    let finish: () => void = () => undefined;
    const onResume = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const container = await show(
      task,
      () => Promise.resolve(runAnswer(task, record, null)),
      onResume,
    );
    expect(text(container)).toContain("Stopped on a refused tool: Bash, Write");
    const open = button("Open as a session");
    click(open);
    click(open);
    expect(onResume).toHaveBeenCalledOnce();
    expect(open.disabled).toBe(true);
    finish();
    await settle();
    expect(open.disabled).toBe(false);
  });

  it("says why there is no result.md for a failed run", async () => {
    const task = botRun({ status: "failed" });
    const record = runRecord({ status: "failed", failure: "timeout", exitCode: null });
    const container = await show(task, () => Promise.resolve(runAnswer(task, record, null)));
    expect(text(container)).toContain("Failed: timeout at 2026-12-10 03:05");
    expect(text(container)).toContain("No result.md: the run ended failed (timeout)");
    expect(container.querySelector("[data-result]")).toBeNull();
  });

  it("says Starting… until the runner writes run.json", async () => {
    const task = botRun({ status: "queued" });
    const container = await show(task, () => Promise.resolve(runAnswer(task, null, null)));
    expect(text(container)).toContain("Starting…");
    expect(text(container)).not.toContain("Run record");
  });

  it("says a closed run with no run.json ended before it wrote one, with no Result", async () => {
    for (const status of ["done", "failed", "stopped", "waiting"] as const) {
      const task = botRun({ status });
      const container = await show(task, () => Promise.resolve(runAnswer(task, null, null)));
      expect(text(container)).toContain("No run.json: the run ended before it wrote one");
      expect(text(container)).not.toContain("Starting…");
      expect(text(container)).not.toContain("Result");
      view?.unmount();
      view = null;
    }
  });

  it("draws the daemon's message and hint when run.json does not parse", async () => {
    const task = botRun({ status: "done" });
    const invalid = new DaemonApiError("run.json for run1 does not parse", {
      code: "run-record-invalid",
      status: 500,
      hint: "Run `agn task delete run1` to remove the run.",
    });
    const container = await show(task, () => Promise.reject(invalid));
    const alert = find<HTMLElement>(container, "[role='alert']");
    expect(alert.textContent).toContain("run.json for run1 does not parse");
    expect(alert.querySelector("code")?.textContent).toBe("agn task delete run1");
  });

  it("disables Refresh while a read is in flight", async () => {
    const task = botRun({ status: "running" });
    let land: (answer: RunResultResponse) => void = () => undefined;
    await show(task, () => new Promise((resolve) => (land = resolve)));
    expect(button("Refresh").disabled).toBe(true);
    land(runAnswer(task, null, null));
    await settle();
    expect(button("Refresh").disabled).toBe(false);
  });

  it("reads the run again on Refresh", async () => {
    const task = botRun({ status: "running" });
    const read = vi.fn(() => Promise.resolve(runAnswer(task, null, null)));
    await show(task, read);
    click(button("Refresh"));
    await settle();
    expect(read).toHaveBeenCalledTimes(2);
  });
});
