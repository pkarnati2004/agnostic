import { afterEach, describe, expect, it, vi } from "vitest";
import { RETRY_ARM_MS } from "./scheduler.js";
import {
  createScheduleDaemon,
  EVERY_MINUTE,
  MINUTE,
  type ScheduleFixture,
} from "./test-schedule.js";

// The scheduler when the ledger itself fails under it.
let fx: ScheduleFixture;

afterEach(() => fx.close());

describe("a row whose fire cannot be written", () => {
  it("fires once, logs, and retries after RETRY_ARM_MS rather than at once", async () => {
    fx = await createScheduleDaemon();
    await fx.added({ trigger: EVERY_MINUTE });
    const recordFired = vi
      .spyOn(fx.daemon.ledger.schedules, "recordFired")
      .mockImplementation(() => {
        throw new Error("disk I/O error");
      });
    await fx.clock.advance(MINUTE);
    expect(recordFired).toHaveBeenCalledTimes(1);
    expect(fx.runs()).toHaveLength(1);
    expect(await fx.daemon.readLog()).toContain("schedule not fired");
    expect(fx.clock.pending()).toBe(1);
    await fx.settled(fx.runs()[0]?.id ?? "", "done");

    await fx.clock.advance(RETRY_ARM_MS - 1);
    expect(recordFired).toHaveBeenCalledTimes(1);
    await fx.clock.advance(1);
    expect(recordFired).toHaveBeenCalledTimes(2);
    await fx.settled(fx.runs()[0]?.id ?? "", "done");

    recordFired.mockRestore();
    await fx.clock.advance(RETRY_ARM_MS);
    expect(fx.events("schedule.fired")).toHaveLength(1);
  });
});

describe("a timer that cannot be armed after a write", () => {
  it("is logged, and the write still answers with its own status", async () => {
    fx = await createScheduleDaemon();
    await fx.added({ trigger: EVERY_MINUTE });
    vi.spyOn(fx.daemon.ledger.schedules, "list").mockImplementationOnce(() => {
      throw new Error("database is locked");
    });
    expect((await fx.add({ trigger: EVERY_MINUTE })).status).toBe(201);
    expect(await fx.daemon.readLog()).toContain("database is locked");
  });
});
