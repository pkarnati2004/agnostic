import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ScheduleResponse, Trigger } from "@agnostic/core";
import { afterEach, describe, expect, it } from "vitest";
import { waitFor } from "./test-daemon.js";
import { createScheduleDaemon, MINUTE, type ScheduleFixture } from "./test-schedule.js";
import { type FakeWatch, fakeWatch } from "./test-watch.js";

// The fake clock drives the quiet period and the gap; the test sends each change through a fake
// `fs.watch` on a real temp folder. The clock starts at the wall time, so a run's own `updatedAt`
// reads as recent.
const QUIET_MS = 1_000;
const GAP_MS = 5 * MINUTE;

let fx: ScheduleFixture;
let spy: FakeWatch;
let watched: string;
let closed = false;

afterEach(async () => {
  // Closing the daemon closes every watch it opened.
  if (!closed) {
    await fx.close();
  }
  closed = false;
  await rm(watched, { recursive: true, force: true });
});

/** A daemon, and the temp folder its schedules watch; `env` may name a file in that folder. */
async function daemon(env: (dir: string) => Record<string, string> = () => ({})): Promise<string> {
  watched = await mkdtemp(join(tmpdir(), "agn-watched-"));
  spy = fakeWatch();
  fx = await createScheduleDaemon({ start: new Date(), env: env(watched), watch: spy.watch });
  return watched;
}

async function watching(path: string): Promise<ScheduleResponse["schedule"]> {
  const opened = spy.counts.opened;
  const trigger: Trigger = { kind: "watch", path, quietMs: QUIET_MS, gapMs: GAP_MS };
  const response = await fx.add({ trigger });
  expect(response.status).toBe(201);
  await waitFor("the watch to open", () => spy.counts.opened > opened);
  return ((await response.json()) as ScheduleResponse).schedule;
}

/** A change the watch has seen: its quiet period is armed on the fake clock. */
async function change(dir: string, name = "note.md"): Promise<void> {
  spy.emit(dir, "change", name);
  // The watch checks its folder is still there before it arms the quiet period.
  await waitFor("the watch to see the change", () => fx.clock.pending() > 0);
}

describe("a watch schedule", () => {
  it("fires via watch once its folder has been quiet, and starts a run", async () => {
    const inbox = await daemon();
    const schedule = await watching(inbox);
    expect(schedule.nextRunAt).toBeNull();
    await change(inbox);
    await fx.clock.advance(QUIET_MS);
    const [run] = fx.runs();
    expect(fx.runs()).toHaveLength(1);
    const [fired] = fx.events("schedule.fired");
    expect(fired?.taskId).toBe(run?.id);
    expect(fired?.payload).toEqual({ scheduleId: schedule.id, bot: "daily", via: "watch" });
    await fx.settled(run?.id ?? "", "done");
  });

  it("drops a change while the bot has a run open, with no skip recorded", async () => {
    const inbox = await daemon(() => ({ BOT_SLEEP: "30" }));
    await watching(inbox);
    await change(inbox, "first.md");
    await fx.clock.advance(QUIET_MS);
    const [open] = fx.runs();
    expect(open?.status).toBe("running");
    await change(inbox, "second.md");
    await fx.clock.advance(QUIET_MS);
    expect(fx.runs()).toHaveLength(1);
    expect(fx.events("schedule.skipped")).toHaveLength(0);
    // Dropped, not deferred: the run ending starts nothing.
    await fx.post(`/tasks/${open?.id}/stop`);
    await fx.settled(open?.id ?? "", "stopped");
    await fx.clock.advance(GAP_MS * 2);
    expect(fx.runs()).toHaveLength(1);
  });

  it("drops a change inside the gap after the last run, and fires on one after it", async () => {
    const inbox = await daemon();
    await watching(inbox);
    await change(inbox, "first.md");
    await fx.clock.advance(QUIET_MS);
    const ended = await fx.settled(fx.runs()[0]?.id ?? "", "done");
    // To 100 ms after the run closed, as the task row stamps it.
    const closedAt = Date.parse(ended.updatedAt);
    await fx.clock.advance(Math.max(0, closedAt - fx.clock.now().getTime()) + 100);
    await change(inbox, "second.md");
    await fx.clock.advance(QUIET_MS);
    expect(fx.runs()).toHaveLength(1);
    await fx.clock.advance(GAP_MS);
    await change(inbox, "third.md");
    await fx.clock.advance(QUIET_MS);
    expect(fx.runs()).toHaveLength(2);
    expect(fx.events("schedule.fired")).toHaveLength(2);
    await fx.settled(fx.runs()[0]?.id ?? "", "done");
  });

  it("starts no second run for the bot's own write into the folder", async () => {
    const inbox = await daemon((dir) => ({ BOT_WRITE: join(dir, "by-the-bot.md") }));
    await watching(inbox);
    await change(inbox);
    await fx.clock.advance(QUIET_MS);
    const [run] = fx.runs();
    const written = () =>
      stat(join(inbox, "by-the-bot.md")).then(
        () => true,
        () => false,
      );
    await waitFor("the bot to write", written, 10_000);
    spy.emit(inbox, "rename", "by-the-bot.md");
    await fx.settled(run?.id ?? "", "done");
    // The run's write armed the quiet period again; it ends inside the gap.
    await waitFor("the watch to see the bot's write", () => fx.clock.pending() > 0);
    await fx.clock.advance(QUIET_MS);
    expect(fx.runs()).toHaveLength(1);
    expect(fx.events("schedule.skipped")).toHaveLength(0);
  });
});

describe("a watch schedule's folder and watcher", () => {
  it("says watch path missing once the folder is removed, and the daemon keeps answering", async () => {
    const inbox = await daemon();
    await watching(inbox);
    await rm(inbox, { recursive: true });
    const [row] = await fx.rows();
    expect(row?.problem).toBe("watch path missing");
    expect((await fx.daemon.request("/health")).status).toBe(200);
  });

  it("closes the watcher on pause, remove and the app's close", async () => {
    const inbox = await daemon();
    const schedule = await watching(inbox);
    expect((await fx.post(`/schedules/${schedule.id}/pause`)).status).toBe(200);
    expect(spy.counts.closed).toBe(1);
    expect((await fx.post(`/schedules/${schedule.id}/resume`)).status).toBe(200);
    expect(spy.counts.opened).toBe(2);
    expect((await fx.post(`/schedules/${schedule.id}`, "DELETE")).status).toBe(200);
    expect(spy.counts.closed).toBe(2);
    await watching(inbox);
    await fx.close();
    closed = true;
    expect(spy.counts).toEqual({ opened: 3, closed: 3 });
  });
});
