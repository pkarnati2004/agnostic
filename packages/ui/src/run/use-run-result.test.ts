// @vitest-environment happy-dom

import type { RunResultResponse, TaskListRow } from "@agnostic/core";
import { DaemonApiError } from "@agnostic/core/browser";
import { act, createElement } from "react";
import { expect, it, vi } from "vitest";
import { render } from "../test/render";
import { stubClient } from "../test/workspace-fixture";
import { botRun, runAnswer, runRecord } from "./run-fixture";
import { type RunResult, useRunResult } from "./use-run-result";

/** Mounts the hook in a host that draws nothing, so a test can move the task and read the state. */
function host(runResult: (id: string) => Promise<RunResultResponse>, task: TaskListRow) {
  const client = stubClient({ runResult });
  const latest: { current: RunResult | null } = { current: null };
  function Host({ row }: { row: TaskListRow }) {
    latest.current = useRunResult(client, row);
    return null;
  }
  const rendered = render(createElement(Host, { row: task }));
  return {
    state: () => latest.current as RunResult,
    rerender: (row: TaskListRow) => rendered.update(createElement(Host, { row })),
    unmount: rendered.unmount,
  };
}

const settle = () =>
  act(async () => {
    await Promise.resolve();
  });

const RUNNING = botRun({ status: "running" });

it("reads the run once on mount and keeps the answer", async () => {
  const answer = runAnswer(RUNNING, runRecord({ status: "running" }), null);
  const runResult = vi.fn(() => Promise.resolve(answer));
  const { state, unmount } = host(runResult, RUNNING);
  await settle();
  expect(runResult).toHaveBeenCalledExactlyOnceWith("run1");
  expect(state().response).toBe(answer);
  expect(state().error).toBeNull();
  unmount();
});

it("reads again when the status or updatedAt moves, and not on an unrelated re-render", async () => {
  const runResult = vi.fn(() => Promise.resolve(runAnswer(RUNNING, null, null)));
  const { rerender, unmount } = host(runResult, RUNNING);
  await settle();
  rerender({ ...RUNNING, title: "renamed" });
  await settle();
  expect(runResult).toHaveBeenCalledTimes(1);
  rerender({ ...RUNNING, status: "done" });
  await settle();
  expect(runResult).toHaveBeenCalledTimes(2);
  rerender({ ...RUNNING, status: "done", updatedAt: "2026-12-10T09:00:00.000Z" });
  await settle();
  expect(runResult).toHaveBeenCalledTimes(3);
  unmount();
});

it("reads again on refresh()", async () => {
  const runResult = vi.fn(() => Promise.resolve(runAnswer(RUNNING, null, null)));
  const { state, unmount } = host(runResult, RUNNING);
  await settle();
  act(() => state().refresh());
  await settle();
  expect(runResult).toHaveBeenCalledTimes(2);
  unmount();
});

it("keeps the last answer beside the error when a read fails", async () => {
  const answer = runAnswer(RUNNING, null, null);
  const invalid = new DaemonApiError("run.json for run1 does not parse", {
    code: "run-record-invalid",
    status: 500,
  });
  const runResult = vi
    .fn<(id: string) => Promise<RunResultResponse>>()
    .mockResolvedValueOnce(answer)
    .mockRejectedValueOnce(invalid);
  const { state, unmount } = host(runResult, RUNNING);
  await settle();
  act(() => state().refresh());
  await settle();
  expect(state().response).toBe(answer);
  expect(state().error).toBe(invalid);
  unmount();
});

it("draws only the newest read when an older answer lands last", async () => {
  let first: (value: RunResultResponse) => void = () => undefined;
  const older = runAnswer(RUNNING, null, "older");
  const newer = runAnswer(RUNNING, null, "newer");
  const runResult = vi
    .fn<(id: string) => Promise<RunResultResponse>>()
    .mockReturnValueOnce(new Promise((resolve) => (first = resolve)))
    .mockResolvedValueOnce(newer);
  const { state, unmount } = host(runResult, RUNNING);
  act(() => state().refresh());
  await settle();
  first(older);
  await settle();
  expect(state().response).toBe(newer);
  unmount();
});

it("is pending from each read until its answer or its failure lands", async () => {
  const runResult = vi
    .fn<(id: string) => Promise<RunResultResponse>>()
    .mockResolvedValueOnce(runAnswer(RUNNING, null, null))
    .mockRejectedValueOnce(new Error("agnd is down"));
  const { state, unmount } = host(runResult, RUNNING);
  expect(state().pending).toBe(true);
  await settle();
  expect(state().pending).toBe(false);
  act(() => state().refresh());
  expect(state().pending).toBe(true);
  await settle();
  expect(state().pending).toBe(false);
  expect(state().error?.message).toBe("agnd is down");
  unmount();
});
