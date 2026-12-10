import { describe, expect, it } from "vitest";
import {
  createScheduleDaemon,
  EVERY_MINUTE,
  MINUTE,
  type ScheduleFixture,
} from "./test-schedule.js";

let fx: ScheduleFixture;

describe("closing the app with a fire in flight", () => {
  it("stops the run the schedule started, and nothing fires after the close", async () => {
    fx = await createScheduleDaemon({ env: { BOT_SLEEP: "30" } });
    await fx.added({ trigger: EVERY_MINUTE });
    await fx.clock.advance(MINUTE);
    const [run] = fx.runs();
    expect(run?.status).not.toBe("stopped");
    const ledger = fx.daemon.ledger;
    const seen = new Set<string>();
    const closing = fx.close();
    let finished = false;
    void closing.then(() => {
      finished = true;
    });
    // The ledger is closed at the very end of the daemon's close; read the run until then.
    while (!finished) {
      try {
        seen.add(ledger.tasks.get(run?.id ?? "")?.status ?? "none");
      } catch {
        break;
      }
      await new Promise((tick) => setImmediate(tick));
    }
    await closing;
    expect(seen.has("stopped")).toBe(true);
    expect(fx.clock.pending()).toBe(0);
    await fx.clock.advance(5 * MINUTE);
    expect(fx.clock.pending()).toBe(0);
  });
});
