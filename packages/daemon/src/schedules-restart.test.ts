import { writeFileSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DoctorResponse, ScheduleResponse, SchedulesResponse } from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeClock } from "./test-clock.js";
import { createTestDaemon, type TestDaemon } from "./test-daemon.js";
import { EVERY_MINUTE, MINUTE, START } from "./test-schedule.js";

// One state directory opened by two daemons in turn, as agnd restarting on the same machine.
let stateDir: string;
let memory: string;
const open: TestDaemon[] = [];

beforeEach(async () => {
  stateDir = await mkdtemp(join(tmpdir(), "agn-restart-"));
  memory = await mkdtemp(join(tmpdir(), "agn-memory-"));
  await mkdir(join(memory, "bots"), { recursive: true });
});

afterEach(async () => {
  for (const daemon of open.splice(0)) {
    await daemon.close();
  }
  await rm(stateDir, { recursive: true, force: true });
  await rm(memory, { recursive: true, force: true });
});

async function daemonAt(at: Date): Promise<TestDaemon> {
  const daemon = await createTestDaemon({
    stateDir,
    clock: fakeClock(at),
    seed: (_ledger, paths) => {
      writeFileSync(paths.config, `memory:\n  path: ${memory}\n`, "utf8");
      writeFileSync(join(memory, "bots", "daily.md"), "---\nprofile: claude-code\n---\nHi.\n");
    },
  });
  open.push(daemon);
  return daemon;
}

async function add(daemon: TestDaemon, body: Record<string, unknown>): Promise<string> {
  const response = await daemon.request("/schedules", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ bot: "daily", ...body }),
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as ScheduleResponse).schedule.id;
}

async function rows(daemon: TestDaemon): Promise<SchedulesResponse["schedules"]> {
  return ((await (await daemon.request("/schedules")).json()) as SchedulesResponse).schedules;
}

describe("schedules across a daemon restart", () => {
  it("lists the same rows with the same next time while that time is still ahead", async () => {
    const first = await daemonAt(START);
    await add(first, { trigger: { kind: "every", everyMs: 60 * MINUTE } });
    await add(first, { trigger: { kind: "daily", time: "08:30", weekdays: ["mon", "fri"] } });
    const paused = await add(first, { trigger: EVERY_MINUTE });
    const inbox = join(memory, "inbox");
    await mkdir(inbox);
    const watch = await add(first, {
      trigger: { kind: "watch", path: inbox, quietMs: 30_000, gapMs: 300_000 },
    });
    expect((await first.request(`/schedules/${paused}/pause`, { method: "POST" })).status).toBe(
      200,
    );
    const before = await rows(first);
    expect(before).toHaveLength(4);
    await first.close();
    open.splice(0);

    const second = await daemonAt(new Date(START.getTime() + 10 * MINUTE));
    const after = await rows(second);
    expect(after).toEqual(before);
    const unscheduled = after.filter((row) => row.nextRunAt === null).map((row) => row.id);
    expect(unscheduled.sort()).toEqual([paused, watch].sort());
    expect(second.ledger.events.after(0, 100).map((event) => event.kind)).not.toContain(
      "schedule.missed",
    );
  });
});

describe("POST /doctor", () => {
  it("answers with the rows GET /schedules lists", async () => {
    const daemon = await daemonAt(START);
    await add(daemon, { trigger: EVERY_MINUTE });
    const response = await daemon.request("/doctor", { method: "POST" });
    const doctor = (await response.json()) as DoctorResponse;
    expect(doctor.schedules).toEqual(await rows(daemon));
    expect(doctor.schedules).toHaveLength(1);
  });
});
