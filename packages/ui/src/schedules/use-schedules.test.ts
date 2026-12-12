// @vitest-environment happy-dom

import type { SchedulesResponse } from "@agnostic/core";
import { DaemonApiError } from "@agnostic/core/browser";
import { act, createElement } from "react";
import { expect, it, vi } from "vitest";
import { render } from "../test/render";
import { stubClient } from "../test/workspace-fixture";
import { scheduleRow } from "./schedule-fixture";
import { type SchedulesState, useSchedules } from "./use-schedules";

const ANSWER: SchedulesResponse = { schedules: [scheduleRow()] };

function host(listSchedules: () => Promise<SchedulesResponse>) {
  const client = stubClient({ listSchedules });
  const latest: { current: SchedulesState | null } = { current: null };
  function Host({ stamp }: { stamp: number }) {
    latest.current = useSchedules(client, stamp);
    return null;
  }
  const rendered = render(createElement(Host, { stamp: 0 }));
  const stamp = (next: number) => rendered.update(createElement(Host, { stamp: next }));
  return { state: () => latest.current as SchedulesState, stamp, unmount: rendered.unmount };
}

const settle = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

it("reads once on mount, once per stamp and once per refresh", async () => {
  const listSchedules = vi.fn(() => Promise.resolve(ANSWER));
  const { state, stamp, unmount } = host(listSchedules);
  expect(state().schedules).toBeNull();
  await settle();
  expect(listSchedules).toHaveBeenCalledTimes(1);
  expect(state().schedules).toEqual(ANSWER.schedules);
  stamp(1);
  await settle();
  stamp(1);
  await settle();
  expect(listSchedules).toHaveBeenCalledTimes(2);
  act(() => state().refresh());
  await settle();
  expect(listSchedules).toHaveBeenCalledTimes(3);
  unmount();
});

it("keeps the last rows when a read fails, and names the error", async () => {
  const reads = [
    () => Promise.resolve(ANSWER),
    () =>
      Promise.reject(
        new DaemonApiError("daemon unreachable", { code: "daemon-unreachable", status: null }),
      ),
  ];
  const { state, stamp, unmount } = host(() =>
    (reads.shift() as () => Promise<SchedulesResponse>)(),
  );
  await settle();
  stamp(1);
  await settle();
  expect(state().schedules).toEqual(ANSWER.schedules);
  expect(state().error?.code).toBe("daemon-unreachable");
  unmount();
});

it("draws only the newest read when an older one lands after it", async () => {
  let first: (answer: SchedulesResponse) => void = () => undefined;
  const reads = [
    () => new Promise<SchedulesResponse>((resolve) => (first = resolve)),
    () => Promise.resolve({ schedules: [] }),
  ];
  const { state, stamp, unmount } = host(() =>
    (reads.shift() as () => Promise<SchedulesResponse>)(),
  );
  stamp(1);
  await settle();
  expect(state().schedules).toEqual([]);
  first(ANSWER);
  await settle();
  expect(state().schedules).toEqual([]);
  unmount();
});
