import { describe, expect, it } from "vitest";
import { createDaemonClient } from "./daemon-client.js";

type Call = { method: string; url: string; body: string | null };

function stubClient() {
  const calls: Call[] = [];
  const client = createDaemonClient({
    token: "tok",
    fetch: (input, init) => {
      calls.push({
        method: init?.method ?? "GET",
        url: String(input),
        body: typeof init?.body === "string" ? init.body : null,
      });
      return Promise.resolve(Response.json({}));
    },
  });
  return { client, calls };
}

describe("the schedule calls", () => {
  it("send the method and path of each call, with the id escaped", async () => {
    const { client, calls } = stubClient();
    await client.listSchedules();
    await client.getSchedule("s 1");
    await client.pauseSchedule("s1");
    await client.resumeSchedule("s1");
    await client.runSchedule("s1");
    await client.removeSchedule("s1");
    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      "GET /schedules",
      "GET /schedules/s%201",
      "POST /schedules/s1/pause",
      "POST /schedules/s1/resume",
      "POST /schedules/s1/run",
      "DELETE /schedules/s1",
    ]);
  });

  it("post the add request as JSON", async () => {
    const { client, calls } = stubClient();
    const body = {
      bot: "daily",
      trigger: { kind: "every" as const, everyMs: 60_000 },
      prompt: "go",
    };
    await client.addSchedule(body);
    expect(calls[0]).toMatchObject({ method: "POST", url: "/schedules" });
    expect(JSON.parse(calls[0]?.body ?? "")).toEqual(body);
  });
});
