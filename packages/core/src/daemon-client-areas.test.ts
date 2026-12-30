import { describe, expect, it } from "vitest";
import { createDaemonClient } from "./daemon-client.js";
import { botCalls } from "./daemon-client-bots.js";
import { branchCalls } from "./daemon-client-branch.js";
import { clientCalls, remoteCalls } from "./daemon-client-clients.js";
import { connectionCalls } from "./daemon-client-connections.js";
import { machineCalls } from "./daemon-client-machine.js";
import { memoryCalls } from "./daemon-client-memory.js";
import { queueCalls } from "./daemon-client-queue.js";
import { repoCalls } from "./daemon-client-repos.js";
import { scheduleCalls } from "./daemon-client-schedules.js";
import { taskCalls } from "./daemon-client-tasks.js";

const json = (): Promise<never> => Promise.reject(new Error("not called"));

describe("createDaemonClient", () => {
  it("exposes every method of every area file, plus events", () => {
    const areas = [
      repoCalls,
      taskCalls,
      branchCalls,
      machineCalls,
      connectionCalls,
      memoryCalls,
      botCalls,
      scheduleCalls,
      queueCalls,
      clientCalls,
      remoteCalls,
    ].flatMap((calls) => Object.keys(calls(json)));
    const client = Object.keys(createDaemonClient({ token: "tok" })).sort();
    expect(client).toEqual([...areas, "events"].sort());
  });

  it("has no method name in two area files", () => {
    const areas = [
      repoCalls,
      taskCalls,
      branchCalls,
      machineCalls,
      connectionCalls,
      memoryCalls,
      botCalls,
      scheduleCalls,
      queueCalls,
      clientCalls,
      remoteCalls,
    ].flatMap((calls) => Object.keys(calls(json)));
    expect(new Set(areas).size).toBe(areas.length);
  });
});
