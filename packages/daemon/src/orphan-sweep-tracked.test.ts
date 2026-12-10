import { isProcessAlive, signalGroup } from "@agnostic/core";
import { afterEach, describe, expect, it } from "vitest";
import { createLogger } from "./log.js";
import { sweepOrphans } from "./orphan-sweep.js";
import { createTaskLifecycle } from "./task-lifecycle.js";
import { type BotFixture, createBotDaemon } from "./test-bot.js";
import { idleExecutor } from "./test-idle-executor.js";

let fx: BotFixture;

afterEach(() => fx.close());

describe("the orphan sweep and a run this daemon started", () => {
  it("never stops a run the daemon is tracking", async () => {
    fx = await createBotDaemon({ env: { BOT_SLEEP: "30" } });
    await fx.writeBot("daily", "---\nprofile: claude-code\n---\nGo.\n");
    const task = await fx.started("daily");
    const pid = task.session?.pid ?? 0;
    try {
      const { ledger, paths, logFile } = fx.daemon;
      const log = createLogger(logFile);
      const lifecycle = createTaskLifecycle({ ledger, executor: idleExecutor(), paths, log });
      // The fixture's own lifecycle is inside the app, so this one tracks the run as the runner does.
      lifecycle.track(task.id, new Promise<void>(() => undefined));

      await sweepOrphans({ ledger, lifecycle, paths, log });

      expect(ledger.tasks.get(task.id)?.status).toBe("running");
      expect(isProcessAlive(pid)).toBe(true);
      expect(await fx.record(task.id)).toMatchObject({ status: "running" });
    } finally {
      signalGroup(pid, "SIGKILL");
    }
  });
});
