import { afterEach, describe, expect, it, vi } from "vitest";
import type { DaemonContext } from "./app.js";
import { createTestDaemon, type TestDaemon, waitFor } from "./test-daemon.js";

const order: string[] = [];
let sweepFails = false;

vi.mock("./orphan-sweep.js", () => ({
  sweepOrphans: async (ctx: DaemonContext) => {
    order.push("sweep begins");
    const reconcileAll = ctx.lifecycle.reconcileAll;
    ctx.lifecycle.reconcileAll = () => {
      order.push("reconcile begins");
      return reconcileAll();
    };
    // Slow, so a start that did not wait for the sweep would reconcile first.
    await new Promise((resolve) => setTimeout(resolve, 100));
    if (sweepFails) {
      throw new Error("the ledger list failed");
    }
    order.push("sweep ends");
  },
}));

let daemon: TestDaemon;

afterEach(async () => {
  order.length = 0;
  sweepFails = false;
  await daemon.close();
});

describe("daemon start", () => {
  it("finishes the orphan sweep before it reconciles the running tasks", async () => {
    daemon = await createTestDaemon();
    await waitFor("the start-up chain to reach reconcile", () =>
      order.includes("reconcile begins"),
    );
    expect(order).toEqual(["sweep begins", "sweep ends", "reconcile begins"]);
  });

  it("still reconciles when the sweep fails, and logs why", async () => {
    sweepFails = true;
    daemon = await createTestDaemon();
    await waitFor("the start-up chain to reach reconcile", () =>
      order.includes("reconcile begins"),
    );
    expect(order).toEqual(["sweep begins", "reconcile begins"]);
    await waitFor("the sweep failure to be logged", async () =>
      (await daemon.readLog()).includes("orphaned runs not swept"),
    );
  });
});
