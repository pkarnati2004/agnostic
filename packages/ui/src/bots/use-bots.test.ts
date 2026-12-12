// @vitest-environment happy-dom

import type { BotsResponse } from "@agnostic/core";
import { DaemonApiError } from "@agnostic/core/browser";
import { act, createElement } from "react";
import { expect, it, vi } from "vitest";
import { bot } from "../settings/connection-fixture";
import { render } from "../test/render";
import { stubClient } from "../test/workspace-fixture";
import { type BotsState, useBots } from "./use-bots";

const ANSWER: BotsResponse = { bots: [bot("daily", [])], folder: "/m/bots" };

function host(listBots: () => Promise<BotsResponse>) {
  const client = stubClient({ listBots });
  const latest: { current: BotsState | null } = { current: null };
  function Host({ stamp }: { stamp: number }) {
    latest.current = useBots(client, stamp);
    return null;
  }
  const rendered = render(createElement(Host, { stamp: 0 }));
  const stamp = (next: number) => rendered.update(createElement(Host, { stamp: next }));
  return { state: () => latest.current as BotsState, stamp, unmount: rendered.unmount };
}

const settle = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

it("reads once on mount, once per stamp and once per refresh", async () => {
  const listBots = vi.fn(() => Promise.resolve(ANSWER));
  const { state, stamp, unmount } = host(listBots);
  await settle();
  expect(listBots).toHaveBeenCalledTimes(1);
  expect(state().bots).toEqual(ANSWER.bots);
  expect(state().folder).toBe("/m/bots");
  stamp(1);
  await settle();
  expect(listBots).toHaveBeenCalledTimes(2);
  stamp(1);
  await settle();
  expect(listBots).toHaveBeenCalledTimes(2);
  act(() => state().refresh());
  await settle();
  expect(listBots).toHaveBeenCalledTimes(3);
  unmount();
});

it("answers null until the first read lands", () => {
  const { state, unmount } = host(() => new Promise(() => undefined));
  expect(state().bots).toBeNull();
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
  const { state, stamp, unmount } = host(() => (reads.shift() as () => Promise<BotsResponse>)());
  await settle();
  stamp(1);
  await settle();
  expect(state().bots).toEqual(ANSWER.bots);
  expect(state().error?.code).toBe("daemon-unreachable");
  unmount();
});

it("exposes a memory-not-set refusal and empties the rows", async () => {
  const listBots = () =>
    Promise.reject(new DaemonApiError("no memory folder", { code: "memory-not-set", status: 409 }));
  const { state, unmount } = host(listBots);
  await settle();
  expect(state().error?.code).toBe("memory-not-set");
  expect(state().bots).toEqual([]);
  unmount();
});
