import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { DoctorResponse } from "@agnostic/core";
import { afterEach, describe, expect, it } from "vitest";
import { createTestDaemon, type TestDaemon } from "../test-daemon.js";
import { NO_HOST } from "../test-detection.js";

let daemon: TestDaemon;

afterEach(() => daemon.close());

async function doctor(): Promise<DoctorResponse> {
  const response = await daemon.request("/doctor", { method: "POST" });
  expect(response.status).toBe(200);
  return (await response.json()) as DoctorResponse;
}

describe("POST /doctor host and memory", () => {
  it("carries the injected host and no memory folder when none is set", async () => {
    daemon = await createTestDaemon();
    const body = await doctor();
    expect(body.host).toEqual(NO_HOST);
    expect(body.memory).toEqual({ path: null, present: false });
  });

  it("reads the memory folder config.yaml names, as it is on disk", async () => {
    daemon = await createTestDaemon();
    const root = join(daemon.home, "memory");
    await mkdir(root);
    await writeFile(daemon.paths.config, `memory:\n  path: ${root}\n`, "utf8");
    expect((await doctor()).memory).toEqual({ path: root, present: true });
  });
});
