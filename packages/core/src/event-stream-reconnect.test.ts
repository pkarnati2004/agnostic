import { afterEach, describe, expect, it, vi } from "vitest";
import type { Event } from "./event.js";
import { type FeedState, streamEvents } from "./event-stream.js";

function statusEvent(id: number): Event {
  return {
    id,
    ts: "2026-09-14T10:00:00.000Z",
    taskId: "task1",
    kind: "task.status",
    payload: { from: "running", to: "waiting" },
  };
}

function sse(...events: Event[]): Response {
  const text = events.map((e) => `id: ${e.id}\ndata: ${JSON.stringify(e)}\n\n`).join("");
  return new Response(text, { status: 200, headers: { "content-type": "text/event-stream" } });
}

function open(
  fetchStub: typeof fetch,
  signal: AbortSignal,
  extra: { reconnectMs?: number; onState?: (state: FeedState) => void } = {},
): AsyncGenerator<Event> {
  return streamEvents({
    fetch: fetchStub,
    baseUrl: "",
    headers: { authorization: "Bearer tok" },
    after: 0,
    signal,
    ...extra,
  });
}

afterEach(() => {
  vi.useRealTimers();
});

describe("streamEvents reconnecting", () => {
  it("reports live, reconnecting after a fetch failure, then live again, resuming from the last id", async () => {
    const states: FeedState[] = [];
    const lastIds: (string | null)[] = [];
    const abort = new AbortController();
    let call = 0;
    const stream = open(
      (_input, init) => {
        call += 1;
        lastIds.push(new Headers(init?.headers).get("last-event-id"));
        if (call === 2) {
          return Promise.reject(new TypeError("Failed to fetch"));
        }
        return Promise.resolve(sse(statusEvent(call === 1 ? 5 : 9)));
      },
      abort.signal,
      { reconnectMs: 0, onState: (state) => states.push(state) },
    );
    const seen: number[] = [];
    for await (const event of stream) {
      seen.push(event.id);
      if (event.id === 9) {
        abort.abort();
      }
    }
    expect(seen).toEqual([5, 9]);
    expect(states).toEqual(["live", "reconnecting", "reconnecting", "live"]);
    expect(lastIds).toEqual([null, "5", "5"]);
  });

  it("waits reconnectMs before the next connection", async () => {
    vi.useFakeTimers();
    const abort = new AbortController();
    let calls = 0;
    const stream = open(
      () => {
        calls += 1;
        return Promise.resolve(sse(statusEvent(calls)));
      },
      abort.signal,
      { reconnectMs: 5_000 },
    );
    const first = await stream.next();
    expect(first.value).toMatchObject({ id: 1 });
    const second = stream.next();
    await vi.advanceTimersByTimeAsync(4_999);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await second).toMatchObject({ value: { id: 2 } });
    expect(calls).toBe(2);
    abort.abort();
  });

  it("ends on an abort during the wait, with no further fetch and no timer left", async () => {
    vi.useFakeTimers();
    const abort = new AbortController();
    let calls = 0;
    const stream = open(
      () => {
        calls += 1;
        return Promise.resolve(sse(statusEvent(1)));
      },
      abort.signal,
      { reconnectMs: 60_000 },
    );
    await stream.next();
    const done = stream.next();
    await vi.advanceTimersByTimeAsync(1_000);
    abort.abort();
    expect(await done).toEqual({ done: true, value: undefined });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(calls).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("ends with no timer when the signal is already aborted as the wait starts", async () => {
    vi.useFakeTimers();
    const abort = new AbortController();
    const stream = open(() => Promise.resolve(sse(statusEvent(1))), abort.signal, {
      reconnectMs: 60_000,
      onState: (state) => {
        if (state === "reconnecting") {
          abort.abort();
        }
      },
    });
    await stream.next();
    const done = stream.next();
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(await done).toEqual({ done: true, value: undefined });
  });

  it("throws the daemon's own error when /events answers with a refusal", async () => {
    const stream = open(
      () =>
        Promise.resolve(
          Response.json({ error: { code: "unauthorized", message: "no token" } }, { status: 401 }),
        ),
      new AbortController().signal,
    );
    const failure = await stream.next().catch((cause: unknown) => cause);
    expect(failure).toMatchObject({ code: "unauthorized", status: 401 });
  });
});
