import { type BotCalls, botCalls } from "./daemon-client-bots.js";
import { type BranchCalls, branchCalls } from "./daemon-client-branch.js";
import {
  type ClientCalls,
  clientCalls,
  type RemoteCalls,
  remoteCalls,
} from "./daemon-client-clients.js";
import { type ConnectionCalls, connectionCalls } from "./daemon-client-connections.js";
import { type MachineCalls, machineCalls } from "./daemon-client-machine.js";
import { type MemoryCalls, memoryCalls } from "./daemon-client-memory.js";
import { type QueueCalls, queueCalls } from "./daemon-client-queue.js";
import { type RepoCalls, repoCalls } from "./daemon-client-repos.js";
import { type ScheduleCalls, scheduleCalls } from "./daemon-client-schedules.js";
import { type TaskCalls, taskCalls } from "./daemon-client-tasks.js";
import { createTransport } from "./daemon-transport.js";
import type { Event } from "./event.js";
import { type FeedState, streamEvents } from "./event-stream.js";

/** One method per daemon route, in one file per API area. */
export type DaemonClient = RepoCalls &
  TaskCalls &
  BranchCalls &
  MachineCalls &
  ConnectionCalls &
  MemoryCalls &
  BotCalls &
  ScheduleCalls &
  QueueCalls &
  ClientCalls &
  RemoteCalls & {
    /**
     * Resumes with `Last-Event-ID` after a drop; ends when `signal` aborts. `onState` hears each
     * connection and each drop.
     */
    events(
      after: number,
      signal: AbortSignal,
      onState?: (state: FeedState) => void,
    ): AsyncIterable<Event>;
  };

/** `baseUrl` defaults to the caller's own origin, which the page wants; the CLI passes the daemon's. */
export function createDaemonClient(opts: {
  baseUrl?: string;
  token: string;
  fetch?: typeof fetch;
}): DaemonClient {
  const { json, base, headers, fetch: doFetch } = createTransport(opts);
  return {
    ...repoCalls(json),
    ...taskCalls(json),
    ...branchCalls(json),
    ...machineCalls(json),
    ...connectionCalls(json),
    ...memoryCalls(json),
    ...botCalls(json),
    ...scheduleCalls(json),
    ...queueCalls(json),
    ...clientCalls(json),
    ...remoteCalls(json),
    events: (after, signal, onState) =>
      streamEvents({
        fetch: doFetch,
        baseUrl: base,
        headers,
        after,
        signal,
        ...(onState === undefined ? {} : { onState }),
      }),
  };
}
