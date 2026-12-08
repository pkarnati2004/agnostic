import { apiError, unreachable } from "./daemon-errors.js";
import type { Event } from "./event.js";
import { readFrames } from "./event-frames.js";

const RECONNECT_MS = 1_000;

/** Whether the client is reading the feed now, or waiting to get back onto it. */
export type FeedState = "live" | "reconnecting";

/**
 * The client's end of `/events`: one connection at a time, resumed from the last id it yielded.
 * The first connect failing is a daemon that is not there, which the caller has to hear about; a
 * drop after that is the daemon restarting, which is worth waiting out. `onState` reports each
 * connection and each drop after the first connection.
 */
export async function* streamEvents(opts: {
  fetch: typeof fetch;
  baseUrl: string;
  headers: Record<string, string>;
  after: number;
  signal: AbortSignal;
  reconnectMs?: number;
  onState?: (state: FeedState) => void;
}): AsyncGenerator<Event> {
  const { baseUrl, headers, signal } = opts;
  const reconnectMs = opts.reconnectMs ?? RECONNECT_MS;
  // Called off `opts` the browser's fetch would see the options object as its `this` and refuse.
  const doFetch = opts.fetch;
  const report = opts.onState ?? (() => undefined);
  let cursor = opts.after;
  let connected = false;
  while (!signal.aborted) {
    let response: Response;
    try {
      response = await doFetch(`${baseUrl}/events?after=${cursor}`, {
        headers: connected ? { ...headers, "last-event-id": String(cursor) } : headers,
        signal,
      });
    } catch (cause) {
      if (signal.aborted) {
        return;
      }
      if (!connected) {
        throw unreachable(baseUrl, cause);
      }
      report("reconnecting");
      await delay(reconnectMs, signal);
      continue;
    }
    if (!response.ok) {
      throw await apiError(response);
    }
    connected = true;
    report("live");
    for await (const event of readFrames(response)) {
      cursor = event.id;
      yield event;
    }
    if (signal.aborted) {
      return;
    }
    report("reconnecting");
    await delay(reconnectMs, signal);
  }
}

/** The wait between connections. It ends early on abort and leaves no listener on the signal. */
function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, ms);
    function stop(): void {
      clearTimeout(timer);
      resolve();
    }
    signal.addEventListener("abort", stop, { once: true });
  });
}
