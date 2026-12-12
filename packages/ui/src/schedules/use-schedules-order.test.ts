// @vitest-environment happy-dom

import type { SchedulesResponse } from "@agnostic/core";
import { DaemonApiError } from "@agnostic/core/browser";
import { act, createElement } from "react";
import { expect, it } from "vitest";
import { render } from "../test/render";
import { stubClient } from "../test/workspace-fixture";
import { scheduleRow } from "./schedule-fixture";
import { type SchedulesState, useSchedules } from "./use-schedules";

const ANSWER: SchedulesResponse = { schedules: [scheduleRow()] };
const DOWN = new DaemonApiError("daemon unreachable", { code: "daemon-unreachable", status: null });

type Read = () => Promise<SchedulesResponse>;

function host(reads: Read[]) {
  const client = stubClient({ listSchedules: () => (reads.shift() as Read)() });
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

it("starts with no rows and no error", () => {
  const { state, unmount } = host([() => new Promise<SchedulesResponse>(() => undefined)]);
  expect(state().schedules).toBeNull();
  expect(state().error).toBeNull();
  unmount();
});

it("drops an older failure that lands after a newer answer", async () => {
  let fail: (cause: unknown) => void = () => undefined;
  const { state, stamp, unmount } = host([
    () => new Promise<SchedulesResponse>((_, reject) => (fail = reject)),
    () => Promise.resolve(ANSWER),
  ]);
  stamp(1);
  await settle();
  fail(DOWN);
  await settle();
  expect(state().schedules).toEqual(ANSWER.schedules);
  expect(state().error).toBeNull();
  unmount();
});

it("clears the error once a later read answers", async () => {
  const { state, stamp, unmount } = host([
    () => Promise.reject(DOWN),
    () => Promise.resolve(ANSWER),
  ]);
  await settle();
  expect(state().error?.code).toBe("daemon-unreachable");
  expect(state().schedules).toBeNull();
  stamp(1);
  await settle();
  expect(state().error).toBeNull();
  expect(state().schedules).toEqual(ANSWER.schedules);
  unmount();
});
