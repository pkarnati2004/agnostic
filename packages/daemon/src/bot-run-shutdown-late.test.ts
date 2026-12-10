import { rm } from "node:fs/promises";
import { isProcessAlive, signalGroup } from "@agnostic/core";
import { describe, expect, it, vi } from "vitest";
import { createBotDaemon } from "./test-bot.js";
import { waitFor } from "./test-daemon.js";

describe("a run that starts while the daemon is closing", () => {
  it("is stopped and recorded before the ledger closes, not left to outlive the daemon", async () => {
    const fx = await createBotDaemon({ env: { BOT_SLEEP: "30" } });
    await fx.writeBot("daily", "---\nprofile: claude-code\n---\nGo.\n");
    const { ledger } = fx.daemon;
    const seen: { pid: number; closed: Promise<void> | null } = { pid: 0, closed: null };
    // The close begins the moment the run's process exists, before the run is tracked.
    const start = ledger.tasks.start.bind(ledger.tasks);
    vi.spyOn(ledger.tasks, "start").mockImplementation((id, input) => {
      const started = start(id, input);
      seen.pid = started.session?.pid ?? 0;
      seen.closed ??= fx.daemon.close();
      return started;
    });
    const atClose: { status: string | undefined } = { status: undefined };
    const close = ledger.close.bind(ledger);
    vi.spyOn(ledger, "close").mockImplementation(() => {
      atClose.status = ledger.tasks.list({})[0]?.status;
      close();
    });
    try {
      expect((await fx.run("daily")).status).toBe(201);
      await seen.closed;
      expect(atClose.status).toBe("stopped");
      await waitFor(`pid ${seen.pid} to be gone`, () => !isProcessAlive(seen.pid));
    } finally {
      signalGroup(seen.pid, "SIGKILL");
      await rm(fx.memory, { recursive: true, force: true });
      await rm(fx.log, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    }
  });
});
