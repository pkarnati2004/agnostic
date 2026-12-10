// @vitest-environment happy-dom

import type { MemoryFilesResponse } from "@agnostic/core";
import { DaemonApiError } from "@agnostic/core/browser";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { render } from "../test/render";
import { stubClient } from "../test/workspace-fixture";
import { ROOT, SIX } from "./memory-fixture";
import { type MemoryFilesState, useMemoryFiles } from "./use-memory-files";

const settle = () =>
  act(async () => {
    for (let i = 0; i < 4; i += 1) {
      await Promise.resolve();
    }
  });

function mount(memoryFiles: () => Promise<MemoryFilesResponse>) {
  const read = vi.fn(memoryFiles);
  const client = stubClient({ memoryFiles: read });
  const seen: { now: MemoryFilesState | null } = { now: null };
  function Probe() {
    seen.now = useMemoryFiles(client);
    return null;
  }
  const rendered = render(<Probe />);
  const state = (): MemoryFilesState => {
    if (seen.now === null) {
      throw new Error("the probe has not rendered");
    }
    return seen.now;
  };
  return { ...rendered, read, state };
}

function deferred() {
  let resolve: (value: MemoryFilesResponse) => void = () => undefined;
  const promise = new Promise<MemoryFilesResponse>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const failure = (code: string, status: number | null) =>
  new DaemonApiError(`failed: ${code}`, { code, status });

describe("useMemoryFiles", () => {
  it("is empty until the first answer, then holds the list", async () => {
    const { state, read, unmount } = mount(() => Promise.resolve(SIX));
    expect(state().files).toBeNull();
    expect(state().error).toBeNull();
    await settle();
    expect(state().files).toEqual(SIX);
    expect(read).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("reads once more per refresh", async () => {
    const { state, read, unmount } = mount(() => Promise.resolve(SIX));
    await settle();
    act(() => state().refresh());
    await settle();
    expect(read).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("names memory-not-set so the tab can tell it from other failures", async () => {
    const { state, unmount } = mount(() => Promise.reject(failure("memory-not-set", 409)));
    await settle();
    expect(state().files).toBeNull();
    expect(state().error?.code).toBe("memory-not-set");
    unmount();
  });

  it("keeps the last list when a refresh fails, and clears the error when the next read works", async () => {
    const answers: (() => Promise<MemoryFilesResponse>)[] = [
      () => Promise.resolve(SIX),
      () => Promise.reject(failure("daemon-unreachable", null)),
      () => Promise.resolve({ root: ROOT, files: [] }),
    ];
    const next = (): Promise<MemoryFilesResponse> => {
      const answer = answers.shift();
      if (answer === undefined) {
        throw new Error("no answer left");
      }
      return answer();
    };
    const { state, unmount } = mount(next);
    await settle();
    act(() => state().refresh());
    await settle();
    expect(state().files).toEqual(SIX);
    expect(state().error?.code).toBe("daemon-unreachable");
    act(() => state().refresh());
    await settle();
    expect(state().files?.files).toEqual([]);
    expect(state().error).toBeNull();
    unmount();
  });

  it("drops an older read that answers after a newer one", async () => {
    const slow = deferred();
    const fast = Promise.resolve({ root: ROOT, files: [] });
    const answers = [slow.promise, fast];
    const { state, unmount } = mount(() => answers.shift() as Promise<MemoryFilesResponse>);
    act(() => state().refresh());
    await settle();
    expect(state().files?.files).toEqual([]);
    slow.resolve(SIX);
    await settle();
    expect(state().files?.files).toEqual([]);
    unmount();
  });

  it("drops an older failure that lands after a newer answer", async () => {
    let reject: (cause: unknown) => void = () => undefined;
    const slow = new Promise<MemoryFilesResponse>((_, no) => {
      reject = no;
    });
    const answers = [slow, Promise.resolve(SIX)];
    const { state, unmount } = mount(() => answers.shift() as Promise<MemoryFilesResponse>);
    act(() => state().refresh());
    await settle();
    reject(failure("daemon-unreachable", null));
    await settle();
    expect(state().error).toBeNull();
    expect(state().files).toEqual(SIX);
    unmount();
  });
});
