import { EventEmitter } from "node:events";
import { watch as fsWatch } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { realClock } from "./clock.js";
import type { Logger } from "./log.js";
import { createWatch, type WatchFn, type WatchHandle } from "./schedule-watch.js";
import { waitFor } from "./test-daemon.js";

// Real timers drive the debounce and the poll in this file: the changes are real fs events.
const QUIET_MS = 200;
const POLL_MS = 100;

const silent: Logger = { debug() {}, info() {}, warn() {}, error() {}, close() {} };
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

let dir: string;
let handles: WatchHandle[] = [];

// With the lid closed macOS stops delivering FSEvents for minutes, so no wait budget helps.
// The probe uses Node's `fs.watch` directly, so a regression in `createWatch` cannot cause a skip.
async function probeFsWatch(): Promise<boolean> {
  const probe = await mkdtemp(join(tmpdir(), "agn-watch-probe-"));
  // FSEvents replays a folder's creation to a watch opened within a few ms of it.
  await sleep(100);
  let delivered = false;
  const watcher = fsWatch(probe, () => {
    delivered = true;
  });
  await writeFile(join(probe, "probe.md"), "x\n");
  const deadline = Date.now() + 2_000;
  while (!delivered && Date.now() < deadline) {
    await sleep(50);
  }
  watcher.close();
  await rm(probe, { recursive: true, force: true });
  if (!delivered) {
    console.warn("fs.watch delivered no event in 2 s (lid closed?); skipping the real-watch cases");
  }
  return delivered;
}

// Top-level, not `beforeAll`: `describe.skipIf` reads the flag while the file is collected.
const fsWatchDelivers = await probeFsWatch();

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "agn-watch-"));
  // FSEvents replays a folder's creation to a watch opened within a few ms of it.
  await sleep(100);
});

afterEach(async () => {
  for (const handle of handles) {
    handle.close();
  }
  handles = [];
  await rm(dir, { recursive: true, force: true });
});

function watch(opts: { watch?: WatchFn; pollMs?: number } = {}) {
  const fired: number[] = [];
  const handle = createWatch({
    path: dir,
    quietMs: QUIET_MS,
    clock: realClock,
    log: silent,
    onQuiet: () => {
      fired.push(Date.now());
    },
    ...opts,
  });
  handles.push(handle);
  return { handle, fired };
}

/** Five writes 20 ms apart; answers when the last one was made. */
async function fiveWrites(): Promise<number> {
  for (let n = 0; n < 5; n += 1) {
    await writeFile(join(dir, `note-${n}.md`), `${n}\n`);
    if (n < 4) {
      await sleep(20);
    }
  }
  return Date.now();
}

describe.skipIf(!fsWatchDelivers)("createWatch on fs.watch", () => {
  it("fires once, a quiet period after the last of five writes", async () => {
    const { handle, fired } = watch();
    const last = await fiveWrites();
    await waitFor("the quiet period to end", () => fired.length > 0, 5_000);
    await sleep(QUIET_MS * 2);
    expect(handle.polling()).toBe(false);
    expect(fired).toHaveLength(1);
    expect((fired[0] ?? 0) - last).toBeGreaterThanOrEqual(QUIET_MS - 10);
  });

  it("ignores a hidden folder and a dot file", async () => {
    const { fired } = watch();
    await mkdir(join(dir, ".hidden"));
    await writeFile(join(dir, ".hidden", "x"), "x\n");
    await writeFile(join(dir, ".DS_Store"), "x\n");
    await sleep(QUIET_MS * 3);
    expect(fired).toHaveLength(0);
  });

  it("fires for a write inside a nested folder", async () => {
    await mkdir(join(dir, "a", "b"), { recursive: true });
    await sleep(100);
    const { fired } = watch();
    await writeFile(join(dir, "a", "b", "deep.md"), "x\n");
    await waitFor("the nested write to fire", () => fired.length === 1, 5_000);
  });

  it("fires for a write in a folder created after the watch opened", async () => {
    const { fired } = watch();
    await mkdir(join(dir, "later"));
    await writeFile(join(dir, "later", "note.md"), "x\n");
    await waitFor("the write to fire", () => fired.length > 0, 5_000);
    await sleep(QUIET_MS * 2);
    expect(fired).toHaveLength(1);
  });

  it("switches to polling when its folder is removed, and fires nothing for the removal", async () => {
    const { handle, fired } = watch({ pollMs: POLL_MS });
    await rm(dir, { recursive: true });
    await waitFor("the watch to poll", () => handle.polling(), 5_000);
    await sleep(QUIET_MS * 2);
    expect(fired).toHaveLength(0);
  });

  it("fires nothing after it is closed", async () => {
    const { handle, fired } = watch();
    await writeFile(join(dir, "note.md"), "x\n");
    await sleep(50);
    handle.close();
    await sleep(QUIET_MS * 2);
    expect(fired).toHaveLength(0);
  });
});

describe("createWatch on its polling fallback", () => {
  it("polls when fs.watch throws, and fires once within a poll and a quiet period", async () => {
    const throws: WatchFn = () => {
      throw Object.assign(new Error("not here"), { code: "ERR_FEATURE_UNAVAILABLE_ON_PLATFORM" });
    };
    const { handle, fired } = watch({ watch: throws, pollMs: POLL_MS });
    expect(handle.polling()).toBe(true);
    // The first walk is the baseline the writes are compared against.
    await sleep(50);
    const last = await fiveWrites();
    await waitFor("the poll to fire", () => fired.length > 0, 5_000);
    await sleep(QUIET_MS * 2);
    expect(fired).toHaveLength(1);
    expect((fired[0] ?? 0) - last).toBeLessThanOrEqual(POLL_MS + QUIET_MS + 100);
  });

  it("polls once the watcher reports an error, and still ignores dot names", async () => {
    const emitter = new EventEmitter();
    let closed = 0;
    const failing: WatchFn = () =>
      Object.assign(emitter, {
        close: () => {
          closed += 1;
        },
      });
    const { handle, fired } = watch({ watch: failing, pollMs: POLL_MS });
    emitter.emit("error", new Error("EMFILE"));
    expect(handle.polling()).toBe(true);
    expect(closed).toBe(1);
    await sleep(50);
    await writeFile(join(dir, ".DS_Store"), "x\n");
    await sleep(POLL_MS * 2 + QUIET_MS);
    expect(fired).toHaveLength(0);
    await writeFile(join(dir, "note.md"), "x\n");
    await waitFor("the poll to fire", () => fired.length === 1, 5_000);
  });
});
