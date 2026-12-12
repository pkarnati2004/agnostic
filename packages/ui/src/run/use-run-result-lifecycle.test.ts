// @vitest-environment happy-dom

import type { RunResultResponse, TaskListRow } from "@agnostic/core";
import { act, createElement } from "react";
import { expect, it, vi } from "vitest";
import { render } from "../test/render";
import { stubClient } from "../test/workspace-fixture";
import { botRun, runAnswer } from "./run-fixture";
import { type RunResult, useRunResult } from "./use-run-result";

const settle = () =>
  act(async () => {
    await Promise.resolve();
  });

const ROW = botRun({ status: "running" });

function mount(runResult: (id: string) => Promise<RunResultResponse>, row: TaskListRow = ROW) {
  const client = stubClient({ runResult });
  const latest: { current: RunResult | null } = { current: null };
  function Host({ task }: { task: TaskListRow }) {
    latest.current = useRunResult(client, task);
    return null;
  }
  const rendered = render(createElement(Host, { task: row }));
  return {
    state: () => latest.current as RunResult,
    rerender: (task: TaskListRow) => rendered.update(createElement(Host, { task })),
    unmount: rendered.unmount,
  };
}

it("starts with no answer and no error before the first read lands", () => {
  const { state, unmount } = mount(() => new Promise(() => undefined));
  expect(state().response).toBeNull();
  expect(state().error).toBeNull();
  unmount();
});

it("ignores a stale answer when two reads overlap and the older lands last", async () => {
  const resolvers: ((value: RunResultResponse) => void)[] = [];
  const runResult = vi.fn(
    () => new Promise<RunResultResponse>((resolve) => resolvers.push(resolve)),
  );
  const { state, rerender, unmount } = mount(runResult);
  rerender({ ...ROW, updatedAt: "2026-12-10T09:00:00.000Z" });
  await settle();
  expect(runResult).toHaveBeenCalledTimes(2);
  const newer = runAnswer(ROW, null, "newer");
  resolvers[1]?.(newer);
  await settle();
  resolvers[0]?.(runAnswer(ROW, null, "older"));
  await settle();
  expect(state().response).toBe(newer);
  unmount();
});

it("does not draw an answer that lands after unmount", async () => {
  let land: (value: RunResultResponse) => void = () => undefined;
  const runResult = vi.fn(() => new Promise<RunResultResponse>((resolve) => (land = resolve)));
  const { state, unmount } = mount(runResult);
  unmount();
  land(runAnswer(ROW, null, "late"));
  await settle();
  expect(state().response).toBeNull();
  expect(runResult).toHaveBeenCalledTimes(1);
});

it("reads again when updatedAt alone moves, and once more per refresh()", async () => {
  const runResult = vi.fn(() => Promise.resolve(runAnswer(ROW, null, null)));
  const { state, rerender, unmount } = mount(runResult);
  await settle();
  rerender({ ...ROW, updatedAt: "2026-12-10T09:00:00.000Z" });
  await settle();
  expect(runResult).toHaveBeenCalledTimes(2);
  rerender({ ...ROW, updatedAt: "2026-12-10T09:00:00.000Z", title: "other", branch: "x" });
  await settle();
  expect(runResult).toHaveBeenCalledTimes(2);
  act(() => state().refresh());
  await settle();
  expect(runResult).toHaveBeenCalledTimes(3);
  unmount();
});
