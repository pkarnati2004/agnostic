// @vitest-environment happy-dom

import type { BotsResponse, ConnectionsResponse } from "@agnostic/core";
import { DaemonApiError } from "@agnostic/core/browser";
import { act, createElement } from "react";
import { expect, it, vi } from "vitest";
import { render } from "../test/render";
import { stubClient } from "../test/workspace-fixture";
import { bot, FILES, LINEAR } from "./connection-fixture";
import { type ConnectionsState, useConnections } from "./use-connections";

type Deferred<T> = { promise: Promise<T>; resolve(value: T): void };

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const FILE = "/Users/you/.agnostic/mcp.yaml";
const answer = (...rows: ConnectionsResponse["connections"]): ConnectionsResponse => ({
  connections: rows,
  file: FILE,
});
const BOTS: BotsResponse = { bots: [bot("daily", ["linear"])], folder: "/m/bots" };

function host(overrides: Parameters<typeof stubClient>[0]) {
  const client = stubClient(overrides);
  const latest: { current: ConnectionsState | null } = { current: null };
  function Host({ open }: { open: boolean }) {
    latest.current = useConnections(client, open);
    return null;
  }
  const rendered = render(createElement(Host, { open: false }));
  const show = (open: boolean) => rendered.update(createElement(Host, { open }));
  return { state: () => latest.current as ConnectionsState, show, unmount: rendered.unmount };
}

const settle = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

it("reads nothing while the section is not in front, and both lists when it opens", async () => {
  const listConnections = vi.fn(() => Promise.resolve(answer(LINEAR)));
  const listBots = vi.fn(() => Promise.resolve(BOTS));
  const { state, show, unmount } = host({ listConnections, listBots });
  await settle();
  expect(listConnections).not.toHaveBeenCalled();
  expect(listBots).not.toHaveBeenCalled();
  show(true);
  await settle();
  expect(state().rows).toEqual([LINEAR]);
  expect(state().file).toBe(FILE);
  expect(state().bots).toEqual(BOTS.bots);
  unmount();
});

it("reads again on refresh, and draws only the newest read when answers cross", async () => {
  const first = deferred<ConnectionsResponse>();
  const second = deferred<ConnectionsResponse>();
  const reads = [first, second];
  const listConnections = vi.fn(() => (reads.shift() as Deferred<ConnectionsResponse>).promise);
  const { state, show, unmount } = host({
    listConnections,
    listBots: () => Promise.resolve(BOTS),
  });
  show(true);
  act(() => state().refresh());
  expect(listConnections).toHaveBeenCalledTimes(2);
  second.resolve(answer(LINEAR, FILES));
  await settle();
  first.resolve(answer(LINEAR));
  await settle();
  expect(state().rows).toEqual([LINEAR, FILES]);
  unmount();
});

it("keeps the rows of the last read and names the error when a read fails", async () => {
  const reads = [
    () => Promise.resolve(answer(LINEAR)),
    () =>
      Promise.reject(
        new DaemonApiError("mcp.yaml is not valid", { code: "ag-file-invalid", status: 400 }),
      ),
  ];
  const { state, show, unmount } = host({
    listConnections: () => (reads.shift() as () => Promise<ConnectionsResponse>)(),
    listBots: () => Promise.resolve(BOTS),
  });
  show(true);
  await settle();
  act(() => state().refresh());
  await settle();
  expect(state().rows).toEqual([LINEAR]);
  expect(state().error?.message).toBe("mcp.yaml is not valid");
  unmount();
});

it("keeps the connection rows and empties used-by when /bots is refused", async () => {
  const reads = [
    () => Promise.resolve(BOTS),
    () =>
      Promise.reject(
        new DaemonApiError("no memory folder", { code: "memory-not-set", status: 409 }),
      ),
  ];
  const { state, show, unmount } = host({
    listConnections: () => Promise.resolve(answer(LINEAR)),
    listBots: () => (reads.shift() as () => Promise<BotsResponse>)(),
  });
  show(true);
  await settle();
  expect(state().bots).toEqual(BOTS.bots);
  act(() => state().refresh());
  await settle();
  expect(state().rows).toEqual([LINEAR]);
  expect(state().bots).toBeNull();
  expect(state().error).toBeNull();
  unmount();
});

it("keeps the last bots when /bots fails for any other reason", async () => {
  const reads = [
    () => Promise.resolve(BOTS),
    () =>
      Promise.reject(
        new DaemonApiError("daemon unreachable", { code: "daemon-unreachable", status: null }),
      ),
  ];
  const { state, show, unmount } = host({
    listConnections: () => Promise.resolve(answer(LINEAR)),
    listBots: () => (reads.shift() as () => Promise<BotsResponse>)(),
  });
  show(true);
  await settle();
  act(() => state().refresh());
  await settle();
  expect(state().bots).toEqual(BOTS.bots);
  unmount();
});
