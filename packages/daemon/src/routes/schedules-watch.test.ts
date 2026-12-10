import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createScheduleDaemon, type ScheduleFixture } from "../test-schedule.js";

// No change is made to any watched folder here, so neither the clock nor a timer is moved.
let fx: ScheduleFixture;

afterEach(() => fx.close());

async function addWatch(path: string, quietMs = 30_000, gapMs = 300_000) {
  const response = await fx.add({ trigger: { kind: "watch", path, quietMs, gapMs } });
  const { error } = (await response.json()) as { error: { code: string; message: string } };
  return { status: response.status, code: error.code, message: error.message };
}

describe("POST /schedules with a watch trigger", () => {
  it("refuses a file, a missing folder and a relative path", async () => {
    fx = await createScheduleDaemon();
    const file = join(fx.memory, "inbox", "note.md");
    await writeFile(file, "x\n");
    for (const path of [file, join(fx.memory, "nope"), "inbox"]) {
      expect(await addWatch(path)).toMatchObject({
        status: 400,
        code: "schedule-watch-path-invalid",
      });
    }
    expect(await fx.rows()).toEqual([]);
  });

  it("refuses agn's home, its runs folder and a folder inside the home", async () => {
    fx = await createScheduleDaemon();
    const { paths } = fx.daemon;
    await mkdir(paths.runs, { recursive: true });
    await mkdir(join(paths.home, "mine"), { recursive: true });
    for (const path of [paths.home, paths.runs, join(paths.home, "mine")]) {
      const refused = await addWatch(path);
      expect(refused).toMatchObject({ status: 400, code: "schedule-watch-path-invalid" });
      expect(refused.message).toContain("inside");
    }
  });

  it("refuses a gap shorter than the quiet period, naming the gap", async () => {
    fx = await createScheduleDaemon();
    const refused = await addWatch(join(fx.memory, "inbox"), 60_000, 30_000);
    expect(refused).toMatchObject({ status: 400, code: "schedule-trigger-invalid" });
    expect(refused.message).toContain("gap");
  });
});
