import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { DoctorResponse } from "@agnostic/core";
import { afterEach, describe, expect, it } from "vitest";
import { createTestDaemon, type TestDaemon } from "../test-daemon.js";
import { NO_HOST } from "../test-detection.js";

let daemon: TestDaemon;

afterEach(() => daemon.close());

async function doctor(body?: unknown): Promise<DoctorResponse> {
  const init =
    body === undefined
      ? { method: "POST" }
      : {
          method: "POST",
          body: JSON.stringify(body),
          headers: { "content-type": "application/json" },
        };
  const response = await daemon.request("/doctor", init);
  expect(response.status).toBe(200);
  return (await response.json()) as DoctorResponse;
}

describe("POST /doctor host and memory per call", () => {
  it("carries host and memory with a plans body too", async () => {
    daemon = await createTestDaemon();
    const body = await doctor({ plans: {} });
    expect(Object.keys(body.host).sort()).toEqual([
      "awake",
      "awakeDetail",
      "container",
      "platform",
    ]);
    expect(Object.keys(body.memory).sort()).toEqual(["path", "present"]);
  });

  it("re-reads memory on each call, so the detection cache does not hold it", async () => {
    daemon = await createTestDaemon();
    expect((await doctor()).memory).toEqual({ path: null, present: false });
    const root = join(daemon.home, "memory");
    await mkdir(root);
    await writeFile(daemon.paths.config, `memory:\n  path: ${root}\n`, "utf8");
    expect((await doctor()).memory).toEqual({ path: root, present: true });
  });

  it("asks the host probe once per doctor call, and never at start", async () => {
    let calls = 0;
    const host = () => {
      calls += 1;
      return Promise.resolve(NO_HOST);
    };
    daemon = await createTestDaemon({ host });
    expect(calls).toBe(0);
    await doctor();
    await doctor();
    expect(calls).toBe(2);
  });
});
