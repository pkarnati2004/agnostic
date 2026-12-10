import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ScheduleResponse, Trigger } from "@agnostic/core";
import { afterEach, describe, expect, it } from "vitest";
import { waitFor } from "./test-daemon.js";
import {
  createScheduleDaemon,
  EVERY_MINUTE,
  MINUTE,
  type ScheduleFixture,
} from "./test-schedule.js";
import { type FakeWatch, fakeWatch } from "./test-watch.js";

// The fake clock drives the quiet period and the gap; the test sends each change through a fake
// `fs.watch` on real temp folders outside the daemon's home.
const QUIET_MS = 1_000;
const GAP_MS = 5 * MINUTE;
const BOTS = {
  daily: "---\nprofile: claude-code\n---\nRead the inbox.\n",
  other: "---\nprofile: claude-code\n---\nRead the other inbox.\n",
};

let fx: ScheduleFixture;
let spy: FakeWatch;
let folders: string[] = [];

afterEach(async () => {
  await fx.close();
  for (const folder of folders) {
    await rm(folder, { recursive: true, force: true });
  }
  folders = [];
});

async function folder(): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), "agn-watched-"));
  folders.push(path);
  return path;
}

async function daemon(env: Record<string, string> = {}): Promise<void> {
  spy = fakeWatch();
  fx = await createScheduleDaemon({ start: new Date(), env, watch: spy.watch, bots: BOTS });
}

async function watching(bot: string, path: string): Promise<ScheduleResponse["schedule"]> {
  const before = spy.counts.opened;
  const trigger: Trigger = { kind: "watch", path, quietMs: QUIET_MS, gapMs: GAP_MS };
  const response = await fx.add({ bot, trigger });
  expect(response.status).toBe(201);
  await waitFor("the watch to open", () => spy.counts.opened > before);
  return ((await response.json()) as ScheduleResponse).schedule;
}

/** A change the watch has seen: its quiet period is armed on the fake clock. */
async function change(dir: string, name: string, armed = 1): Promise<void> {
  spy.emit(dir, "change", name);
  // The watch checks its folder is still there before it arms the quiet period.
  await waitFor("the watch to see the change", () => fx.clock.pending() >= armed);
}

const runsOf = (bot: string) => fx.daemon.ledger.tasks.list({ bot });

describe("watch schedules through the daemon", () => {
  it("starts a task that has origin bot and names the bot", async () => {
    await daemon();
    const inbox = await folder();
    await watching("daily", inbox);
    await change(inbox, "note.md");
    await fx.clock.advance(QUIET_MS);
    const [run] = fx.runs();
    expect(run).toMatchObject({ origin: "bot", bot: "daily" });
    await fx.settled(run?.id ?? "", "done");
  });

  it("fires nothing while paused, and fires again once resumed", async () => {
    await daemon();
    const inbox = await folder();
    const schedule = await watching("daily", inbox);
    expect((await fx.post(`/schedules/${schedule.id}/pause`)).status).toBe(200);
    // The paused schedule's watch is closed, so this change reaches no listener.
    spy.emit(inbox, "change", "paused.md");
    await fx.clock.advance(QUIET_MS * 2);
    expect(fx.runs()).toHaveLength(0);
    expect((await fx.post(`/schedules/${schedule.id}/resume`)).status).toBe(200);
    await waitFor("the watch to reopen", () => spy.counts.opened === 2);
    await change(inbox, "resumed.md");
    await fx.clock.advance(QUIET_MS);
    expect(fx.runs()).toHaveLength(1);
    await fx.settled(fx.runs()[0]?.id ?? "", "done");
  });

  it("fires two schedules on two folders independently", async () => {
    await daemon();
    const [first, second] = [await folder(), await folder()];
    const a = await watching("daily", first);
    const b = await watching("other", second);
    await change(first, "a.md");
    await fx.clock.advance(QUIET_MS);
    expect(runsOf("daily")).toHaveLength(1);
    expect(runsOf("other")).toHaveLength(0);
    await change(second, "b.md");
    await fx.clock.advance(QUIET_MS);
    expect(runsOf("other")).toHaveLength(1);
    const fired = fx.events("schedule.fired").map((event) => event.payload);
    expect(fired).toEqual([
      { scheduleId: a.id, bot: "daily", via: "watch" },
      { scheduleId: b.id, bot: "other", via: "watch" },
    ]);
    for (const run of [...runsOf("daily"), ...runsOf("other")]) {
      await fx.settled(run.id, "done");
    }
  });

  it("drops a watch fire while the bot's run from an every schedule is open", async () => {
    await daemon({ BOT_SLEEP: "30" });
    const inbox = await folder();
    await fx.added({ trigger: EVERY_MINUTE });
    await fx.clock.advance(MINUTE);
    const [open] = fx.runs();
    expect(open?.status).toBe("running");
    await watching("daily", inbox);
    await change(inbox, "note.md", 2);
    await fx.clock.advance(QUIET_MS);
    expect(fx.runs()).toHaveLength(1);
    expect(fx.events("schedule.fired").map((event) => event.payload)).toHaveLength(1);
    expect(fx.events("schedule.skipped")).toHaveLength(0);
    await fx.post(`/tasks/${open?.id}/stop`);
    await fx.settled(open?.id ?? "", "stopped");
  });
});
