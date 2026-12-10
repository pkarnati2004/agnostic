import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { realClock } from "./clock.js";
import type { Logger } from "./log.js";
import { createWatch, type WatchFn, type WatchHandle } from "./schedule-watch.js";
import { waitFor } from "./test-daemon.js";
import { type FakeWatch, fakeWatch } from "./test-watch.js";

// Real timers, as in schedule-watch.test.ts: the edges that file leaves open. The test sends each
// `fs.watch` event through a fake; the polling fallback walks the real folder.
const QUIET_MS = 200;
const POLL_MS = 100;

const silent: Logger = { debug() {}, info() {}, warn() {}, error() {}, close() {} };
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const throws: WatchFn = () => {
  throw new Error("no fs.watch here");
};

let dir: string;
let spy: FakeWatch;
let handles: WatchHandle[] = [];

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "agn-watch-edge-"));
  spy = fakeWatch();
});

afterEach(async () => {
  for (const handle of handles) {
    handle.close();
  }
  handles = [];
  await rm(dir, { recursive: true, force: true });
});

type WatchOpts = { watch?: WatchFn; pollMs?: number; log?: Logger; fail?: () => boolean };

/** A watch on `dir`; its `onQuiet` records the time, then rejects while `fail` says so. */
function watch({ fail = () => false, ...opts }: WatchOpts = {}) {
  const fired: number[] = [];
  const handle = createWatch({
    path: dir,
    quietMs: QUIET_MS,
    clock: realClock,
    log: silent,
    watch: spy.watch,
    onQuiet: async () => {
      fired.push(Date.now());
      if (fail()) {
        throw new Error("run refused");
      }
    },
    ...opts,
  });
  handles.push(handle);
  return { handle, fired };
}

describe("createWatch", () => {
  it("fires twice for two writes with a quiet period between them", async () => {
    const { fired } = watch();
    spy.emit(dir, "rename", "one.md");
    await waitFor("the first fire", () => fired.length === 1, 2_000);
    spy.emit(dir, "rename", "two.md");
    await waitFor("the second fire", () => fired.length === 2, 2_000);
    expect((fired[1] ?? 0) - (fired[0] ?? 0)).toBeGreaterThanOrEqual(QUIET_MS - 10);
  });

  it("fires for a write in a folder that was made after the watch opened", async () => {
    const { fired } = watch();
    await mkdir(join(dir, "later"));
    spy.emit(dir, "rename", "later");
    await sleep(50);
    await writeFile(join(dir, "later", "note.md"), "x\n");
    spy.emit(dir, "rename", join("later", "note.md"));
    await waitFor("the fire", () => fired.length === 1, 2_000);
  });

  it("logs an onQuiet that rejects and fires again on the next change", async () => {
    const warned: string[] = [];
    const log: Logger = { ...silent, warn: (message) => warned.push(message) };
    let failing = true;
    const { handle, fired } = watch({ log, fail: () => failing });
    spy.emit(dir, "rename", "one.md");
    await waitFor("the first fire", () => fired.length === 1, 2_000);
    await waitFor("the rejection to be logged", () => warned.includes("watch run not started"));
    failing = false;
    spy.emit(dir, "rename", "two.md");
    await waitFor("the second fire", () => fired.length === 2, 2_000);
    expect(handle.polling()).toBe(false);
    expect(warned).toEqual(["watch run not started"]);
  });
});

describe("createWatch polling", () => {
  it("walks past a link that points back up the tree", async () => {
    await mkdir(join(dir, "sub"));
    await symlink(dir, join(dir, "sub", "loop"));
    const { handle, fired } = watch({ watch: throws, pollMs: POLL_MS });
    expect(handle.polling()).toBe(true);
    await sleep(POLL_MS + 50);
    await writeFile(join(dir, "sub", "note.md"), "x\n");
    await waitFor("the poll to fire", () => fired.length === 1, 2_000);
    await sleep(QUIET_MS * 2);
    expect(fired).toHaveLength(1);
  });

  it("fires nothing for hidden names inside a subfolder, then once for a visible file", async () => {
    await mkdir(join(dir, "sub"));
    const { fired } = watch({ watch: throws, pollMs: POLL_MS });
    await sleep(POLL_MS + 50);
    await writeFile(join(dir, "sub", ".DS_Store"), "x\n");
    await mkdir(join(dir, "sub", ".hidden"));
    await writeFile(join(dir, "sub", ".hidden", "x"), "x\n");
    await sleep(POLL_MS * 2 + QUIET_MS + 50);
    expect(fired).toHaveLength(0);
    await writeFile(join(dir, "sub", "real.md"), "x\n");
    await waitFor("the poll to fire", () => fired.length === 1, 2_000);
    await sleep(POLL_MS * 2 + QUIET_MS);
    expect(fired).toHaveLength(1);
  });

  it("fires for a new file in a folder that is made again after it was removed", async () => {
    const { handle, fired } = watch({ pollMs: POLL_MS });
    await rm(dir, { recursive: true });
    spy.emit(dir, "rename", null);
    await waitFor("the watch to poll", () => handle.polling(), 2_000);
    await sleep(POLL_MS * 2 + QUIET_MS);
    expect(fired).toHaveLength(0);
    await mkdir(dir);
    await writeFile(join(dir, "back.md"), "x\n");
    await waitFor("the poll to fire", () => fired.length === 1, 3_000);
  });

  it("fires nothing for a change made and then closed before the next poll", async () => {
    const { handle, fired } = watch({ watch: throws, pollMs: POLL_MS });
    await sleep(50);
    await writeFile(join(dir, "note.md"), "x\n");
    await sleep(POLL_MS + 50);
    handle.close();
    await sleep(QUIET_MS * 2);
    expect(fired).toHaveLength(0);
  });
});
