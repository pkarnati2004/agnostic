import { writeFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Profile, RunRecord, Task, TaskResponse } from "@agnostic/core";
import type { Ledger } from "@agnostic/ledger";
import type { Clock } from "./clock.js";
import type { Detection } from "./detection-cache.js";
import type { WatchFn } from "./schedule-watch.js";
import { createTestDaemon, type TestDaemon, waitFor } from "./test-daemon.js";
import { fixtureDetection, fixtureProfile } from "./test-detection.js";

// Not part of the package's exports: the machine a bot test runs on.
const BOT_HARNESS = fileURLToPath(
  new URL("../../../tests/fixtures/bin/bot/claude", import.meta.url),
);

export type BotFixture = {
  daemon: TestDaemon;
  memory: string;
  /** Where the fake harness keeps each run's prompt, argv and directory, under the task id. */
  log: string;
  writeBot(name: string, text: string): Promise<void>;
  run(name: string, body?: Record<string, unknown>): Promise<Response>;
  /** Posts a run that has to start, and answers its task. */
  started(name: string, body?: Record<string, unknown>): Promise<Task>;
  settled(id: string, status?: Task["status"]): Promise<Task>;
  seen(
    id: string,
    file: "prompt.txt" | "args.txt" | "argv.txt" | "env.txt" | "pid.txt" | "child.txt",
  ): Promise<string>;
  record(id: string): Promise<RunRecord>;
  close(): Promise<void>;
};

export type BotDaemonOptions = {
  env?: Record<string, string>;
  botRunTimeoutMs?: number;
  /** More of config.yaml under the memory key; null leaves the memory folder unset. */
  config?: string;
  memory?: boolean;
  profiles?: Profile[];
  clock?: Clock;
  watch?: WatchFn;
  /** Bot files, by name, written before the app starts, for a schedule that fires at start. */
  bots?: Record<string, string>;
  seed?: (ledger: Ledger) => void;
};

/** Claude Code and Codex on the fake one-shot harness, and Pi installed with no unattended form. */
function detection(profiles: Profile[] | undefined): Detection {
  const found = fixtureDetection(["fable"], ["claude-code", "codex", "pi"]);
  return {
    ...found,
    harnesses: found.harnesses.map((row) => ({
      ...row,
      path: row.harness === "pi" ? "/opt/bin/pi" : BOT_HARNESS,
    })),
    profiles: profiles ?? [
      fixtureProfile(null),
      fixtureProfile("fable"),
      fixtureProfile(null, { harness: "pi" }),
    ],
  };
}

export async function createBotDaemon(opts: BotDaemonOptions = {}): Promise<BotFixture> {
  const memory = await mkdtemp(join(tmpdir(), "agn-memory-"));
  const log = await mkdtemp(join(tmpdir(), "agn-bot-log-"));
  await mkdir(join(memory, "bots"), { recursive: true });
  await mkdir(join(memory, "inbox"), { recursive: true });
  const daemon = await createTestDaemon({
    tmux: true,
    detect: () => Promise.resolve(detection(opts.profiles)),
    env: { BOT_LOG: log, ...opts.env },
    ...(opts.botRunTimeoutMs === undefined ? {} : { botRunTimeoutMs: opts.botRunTimeoutMs }),
    ...(opts.clock === undefined ? {} : { clock: opts.clock }),
    ...(opts.watch === undefined ? {} : { watch: opts.watch }),
    // Before the app starts: its scheduler reads the config and the bot files at start.
    seed: (ledger, paths) => {
      const memoryLine = opts.memory === false ? "" : `memory:\n  path: ${memory}\n`;
      writeFileSync(paths.config, `${memoryLine}${opts.config ?? ""}`, "utf8");
      for (const [name, text] of Object.entries(opts.bots ?? {})) {
        writeFileSync(join(memory, "bots", `${name}.md`), text, "utf8");
      }
      opts.seed?.(ledger);
    },
  });
  const run: BotFixture["run"] = (name, body = {}) =>
    daemon.request(`/bots/${name}/run`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const get = async (id: string): Promise<Task> =>
    ((await (await daemon.request(`/tasks/${id}`)).json()) as TaskResponse).task;
  return {
    daemon,
    memory,
    log,
    writeBot: (name, text) => writeFile(join(memory, "bots", `${name}.md`), text, "utf8"),
    run,
    started: async (name, body) => {
      const response = await run(name, body);
      if (response.status !== 201) {
        throw new Error(`run answered ${response.status}: ${await response.text()}`);
      }
      return ((await response.json()) as { task: Task }).task;
    },
    settled: async (id, status) => {
      await waitFor(`task ${id} ${status ?? "closed"}`, async () => {
        const now = (await get(id)).status;
        return status === undefined ? ["done", "failed", "stopped"].includes(now) : now === status;
      });
      return await get(id);
    },
    seen: (id, file) => readFile(join(log, id, file), "utf8"),
    record: async (id) =>
      JSON.parse(await readFile(join(daemon.paths.runs, id, "run.json"), "utf8")) as RunRecord,
    close: async () => {
      await daemon.close();
      await rm(memory, { recursive: true, force: true });
      // A run the test never waited for may still be writing its log as the daemon closes.
      await rm(log, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    },
  };
}
