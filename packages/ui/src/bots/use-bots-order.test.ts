// @vitest-environment happy-dom

import type { BotsResponse } from "@agnostic/core";
import { DaemonApiError } from "@agnostic/core/browser";
import { act, createElement } from "react";
import { expect, it } from "vitest";
import { bot } from "../settings/connection-fixture";
import { render } from "../test/render";
import { stubClient } from "../test/workspace-fixture";
import { type BotsState, useBots } from "./use-bots";

type Pending = { resolve(answer: BotsResponse): void; reject(cause: unknown): void };

function host() {
  const pending: Pending[] = [];
  const client = stubClient({
    listBots: () =>
      new Promise<BotsResponse>((resolve, reject) => pending.push({ resolve, reject })),
  });
  const latest: { current: BotsState | null } = { current: null };
  function Host({ stamp }: { stamp: number }) {
    latest.current = useBots(client, stamp);
    return null;
  }
  const rendered = render(createElement(Host, { stamp: 0 }));
  return {
    pending,
    state: () => latest.current as BotsState,
    stamp: (next: number) => rendered.update(createElement(Host, { stamp: next })),
    unmount: rendered.unmount,
  };
}

const settle = () => act(async () => void (await Promise.resolve()));
const answer = (...names: string[]): BotsResponse => ({
  bots: names.map((name) => bot(name, [])),
  folder: "/m/bots",
});

it("drops an older answer that lands after a newer one", async () => {
  const { pending, state, stamp, unmount } = host();
  stamp(1);
  await settle();
  expect(pending).toHaveLength(2);
  pending[1]?.resolve(answer("new"));
  await settle();
  pending[0]?.resolve(answer("old"));
  await settle();
  expect(state().bots?.map((row) => row.name)).toEqual(["new"]);
  unmount();
});

it("drops an older failure that lands after a newer answer", async () => {
  const { pending, state, stamp, unmount } = host();
  stamp(1);
  await settle();
  pending[1]?.resolve(answer("new"));
  await settle();
  pending[0]?.reject(new DaemonApiError("late", { code: "bots-unreadable", status: 500 }));
  await settle();
  expect(state().error).toBeNull();
  expect(state().bots?.map((row) => row.name)).toEqual(["new"]);
  unmount();
});

it("clears the error when the next read succeeds", async () => {
  const { pending, state, stamp, unmount } = host();
  pending[0]?.reject(new DaemonApiError("down", { code: "bots-unreadable", status: 500 }));
  await settle();
  expect(state().error?.code).toBe("bots-unreadable");
  expect(state().bots).toBeNull();
  stamp(1);
  await settle();
  pending[1]?.resolve(answer("daily"));
  await settle();
  expect(state().error).toBeNull();
  expect(state().bots).toHaveLength(1);
  unmount();
});
