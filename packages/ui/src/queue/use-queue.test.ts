// @vitest-environment happy-dom

import type { QueueResponse, QueueRow } from "@agnostic/core";
import { act, createElement } from "react";
import { expect, it, vi } from "vitest";
import { taskRow } from "../changes/changes-fixture";
import { render } from "../test/render";
import { stubClient } from "../test/workspace-fixture";
import { useQueue } from "./use-queue";

const QUESTION: QueueRow = { kind: "question", task: taskRow({ id: "t1", status: "waiting" }) };

const answer = (rows: QueueRow[]): QueueResponse => ({ rows, cursor: 4 });

/** Mounts the hook in a host that draws nothing, so a test can move the stamp and read the state. */
function host(queue: () => Promise<QueueResponse>) {
  const client = stubClient({ queue });
  const latest: { current: { rows: QueueRow[] } | null } = { current: null };
  function Host({ stamp }: { stamp: number }) {
    latest.current = useQueue(client, stamp);
    return null;
  }
  const rendered = render(createElement(Host, { stamp: 1 }));
  return {
    state: () => latest.current as { rows: QueueRow[] },
    stamp: (stamp: number) => rendered.update(createElement(Host, { stamp })),
    unmount: rendered.unmount,
  };
}

const settle = () =>
  act(async () => {
    await Promise.resolve();
  });

it("reads the queue once on mount", async () => {
  const queue = vi.fn(() => Promise.resolve(answer([QUESTION])));
  const { state, unmount } = host(queue);
  await settle();
  expect(queue).toHaveBeenCalledOnce();
  expect(state()).toEqual({ rows: [QUESTION] });
  unmount();
});

it("reads it again for each stamp change and not otherwise", async () => {
  const queue = vi.fn(() => Promise.resolve(answer([])));
  const { stamp, unmount } = host(queue);
  await settle();
  stamp(1);
  await settle();
  expect(queue).toHaveBeenCalledTimes(1);
  stamp(2);
  await settle();
  stamp(3);
  await settle();
  expect(queue).toHaveBeenCalledTimes(3);
  unmount();
});

it("keeps the last rows when a read fails", async () => {
  const queue = vi
    .fn<() => Promise<QueueResponse>>()
    .mockResolvedValueOnce(answer([QUESTION]))
    .mockRejectedValueOnce(new Error("agnd is not answering"));
  const { state, stamp, unmount } = host(queue);
  await settle();
  stamp(2);
  await settle();
  expect(state().rows).toEqual([QUESTION]);
  unmount();
});

it("draws the newest read's answer when an older one lands after it", async () => {
  let first: (response: QueueResponse) => void = () => undefined;
  const queue = vi
    .fn<() => Promise<QueueResponse>>()
    .mockReturnValueOnce(new Promise((resolve) => (first = resolve)))
    .mockResolvedValueOnce(answer([]));
  const { state, stamp, unmount } = host(queue);
  stamp(2);
  await settle();
  first(answer([QUESTION]));
  await settle();
  expect(state().rows).toEqual([]);
  unmount();
});

it("does not read again when the host re-renders with the same stamp", async () => {
  const queue = vi.fn(() => Promise.resolve(answer([QUESTION])));
  const { stamp, state, unmount } = host(queue);
  await settle();
  stamp(1);
  stamp(1);
  await settle();
  expect(queue).toHaveBeenCalledOnce();
  expect(state().rows).toEqual([QUESTION]);
  unmount();
});

it("draws nothing from an answer that lands after the page has unmounted", async () => {
  let land: (response: QueueResponse) => void = () => undefined;
  const queue = vi.fn(() => new Promise<QueueResponse>((resolve) => (land = resolve)));
  const { state, unmount } = host(queue);
  const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  unmount();
  land(answer([QUESTION]));
  await settle();
  expect(state().rows).toEqual([]);
  expect(error).not.toHaveBeenCalled();
  error.mockRestore();
});
