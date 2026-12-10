import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isProcessAlive, type RunRecord, signalGroup, type Task } from "@agnostic/core";
import { describe, expect, it, vi } from "vitest";
import { createBotDaemon } from "./test-bot.js";
import { waitFor } from "./test-daemon.js";

const DAILY = "---\nprofile: claude-code\n---\nRead the inbox.\n";

/** What the daemon has on disk at the moment its ledger closes, read before the home is removed. */
type AtLedgerClose = { status: Task["status"] | undefined; record: RunRecord; log: string };

describe("a daemon that shuts down while an unattended run is going", () => {
  it("stops the run and records it before the ledger closes", async () => {
    const fx = await createBotDaemon({ env: { BOT_SLEEP: "30", BOT_CHILD: "30" } });
    await fx.writeBot("daily", DAILY);
    const task = await fx.started("daily");
    const pid = task.session?.pid ?? 0;
    try {
      let child = 0;
      await waitFor("the tool process to start", async () => {
        child = Number((await fx.seen(task.id, "child.txt").catch(() => "")).trim());
        return child > 0;
      });
      const { ledger, paths, logFile } = fx.daemon;
      const seen: { at: AtLedgerClose | null } = { at: null };
      const close = ledger.close.bind(ledger);
      vi.spyOn(ledger, "close").mockImplementation(() => {
        const file = join(paths.runs, task.id, "run.json");
        seen.at = {
          status: ledger.tasks.get(task.id)?.status,
          record: JSON.parse(readFileSync(file, "utf8")) as RunRecord,
          log: existsSync(logFile) ? readFileSync(logFile, "utf8") : "",
        };
        close();
      });

      await fx.close();

      expect(seen.at?.status).toBe("stopped");
      expect(seen.at?.record).toMatchObject({ status: "stopped", failure: null });
      expect(seen.at?.record.endedAt).not.toBeNull();
      expect(seen.at?.log).not.toMatch(/not recorded|not closed|not stopped/);
      expect(isProcessAlive(pid)).toBe(false);
      await waitFor(`pid ${child} to be gone`, () => !isProcessAlive(child));
    } finally {
      signalGroup(pid, "SIGKILL");
    }
  });
});
