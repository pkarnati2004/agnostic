import { watch as fsWatch } from "node:fs";
import { lstat, readdir, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { type AgnosticPaths, errorCode, errorMessage, isDirectory } from "@agnostic/core";
import type { Clock, ClockTimer } from "./clock.js";
import { DaemonError } from "./error.js";
import type { Logger } from "./log.js";

/** How often a watch that cannot use `fs.watch` walks its folder instead (pick 9). */
const WATCH_POLL_MS = 10_000;

/** What a watch reads of the object `fs.watch` returns. */
type Watcher = { close(): void; on(event: "error", listener: (error: Error) => void): unknown };

/** `fs.watch`, or a test's stand-in for it. */
export type WatchFn = (
  path: string,
  options: { recursive: boolean },
  listener: (event: string, filename: string | null) => void,
) => Watcher;

export type WatchHandle = { close(): void; polling(): boolean };

type WatchDeps = {
  path: string;
  quietMs: number;
  clock: Clock;
  log: Logger;
  /** Called once a change has been followed by `quietMs` of no change; may return its work. */
  onQuiet: () => void | Promise<void>;
  pollMs?: number;
  watch?: WatchFn;
};

/**
 * Pick 9: `fs.watch` over the whole tree where the platform has it; when it throws, reports an
 * error, or loses its folder, a walk every `pollMs` instead. A name starting with `.` is ignored
 * at any depth, so `.git`, `.DS_Store` and editor swap files start nothing.
 */
export function createWatch(deps: WatchDeps): WatchHandle {
  const quiet = quietTimer(deps);
  let watcher: Watcher | null = null;
  let poller: { close(): void } | null = null;
  let closed = false;

  const fallBack = (cause: unknown): void => {
    if (closed || poller !== null) {
      return;
    }
    watcher?.close();
    watcher = null;
    deps.log.warn("watch polling its folder", { message: errorMessage(cause) });
    poller = createPoller(deps, deps.pollMs ?? WATCH_POLL_MS, quiet.touch);
  };

  // Any event may be the folder itself going away, which `fs.watch` does not report as an error.
  const onEvent = async (filename: string | null): Promise<void> => {
    // An unreadable folder answers `false` too, and polling is the right answer to both.
    if (!(await isDirectory(deps.path))) {
      fallBack(new Error(`${deps.path} is gone or unreadable`));
      return;
    }
    if (filename === null || !hidden(filename)) {
      quiet.touch();
    }
  };

  try {
    watcher = (deps.watch ?? fsWatch)(deps.path, { recursive: true }, (_event, filename) => {
      void onEvent(filename);
    });
    watcher.on("error", fallBack);
  } catch (cause) {
    fallBack(cause);
  }

  return {
    polling: () => poller !== null,
    close: () => {
      closed = true;
      watcher?.close();
      watcher = null;
      poller?.close();
      quiet.close();
    },
  };
}

/** Each change restarts the wait; `onQuiet` runs once the folder has been still for `quietMs`. */
function quietTimer(deps: WatchDeps): { touch(): void; close(): void } {
  let timer: ClockTimer | null = null;
  let closed = false;
  // A folder removed after its last change has nothing left for a run to read.
  // A watch closed while the folder is checked starts nothing.
  const settled = async (): Promise<void> => {
    if (closed || !(await isDirectory(deps.path)) || closed) {
      return;
    }
    try {
      await deps.onQuiet();
    } catch (cause) {
      deps.log.warn("watch run not started", { message: errorMessage(cause) });
    }
  };
  const clear = (): void => {
    if (timer !== null) {
      deps.clock.clearTimeout(timer);
      timer = null;
    }
  };
  return {
    touch: () => {
      if (closed) {
        return;
      }
      clear();
      // The work is returned so a test clock can wait for it; a real timer drops it.
      timer = deps.clock.setTimeout(() => {
        timer = null;
        return settled();
      }, deps.quietMs);
    },
    close: () => {
      closed = true;
      clear();
    },
  };
}

/** The fallback: a walk every `pollMs`, and a change whenever two walks differ. */
function createPoller(deps: WatchDeps, pollMs: number, changed: () => void): { close(): void } {
  let timer: ClockTimer | null = null;
  let closed = false;
  let seen: Map<string, string> | null = null;
  // An unreadable folder stays unreadable for many polls; each distinct reason is logged once.
  let lastWarning: string | null = null;
  const poll = async (): Promise<void> => {
    timer = null;
    try {
      const now = await snapshot(deps.path);
      if (!closed && seen !== null && differs(seen, now)) {
        changed();
      }
      seen = now;
      lastWarning = null;
    } catch (cause) {
      const message = errorMessage(cause);
      if (message !== lastWarning) {
        lastWarning = message;
        deps.log.warn("watched folder not read", { message });
      }
    }
    if (!closed) {
      timer = deps.clock.setTimeout(poll, pollMs);
    }
  };
  void poll();
  return {
    close: () => {
      closed = true;
      if (timer !== null) {
        deps.clock.clearTimeout(timer);
      }
    },
  };
}

/**
 * The folder a watch may be pointed at: one that exists, and not agn's own home, which agn writes
 * to all the time, so a watch there would fire on agn's own work.
 */
export async function assertWatchPath(paths: AgnosticPaths, path: string): Promise<void> {
  if (!isAbsolute(path)) {
    throw invalid(`watch path ${path} is not absolute`, "Pass the folder's full path.");
  }
  const real = await realpath(path).catch(() => null);
  if (real === null) {
    throw invalid(
      `watch folder ${path} does not exist`,
      "Create the folder, or watch one that does.",
    );
  }
  if (!(await stat(real)).isDirectory()) {
    throw invalid(`watch path ${path} is a file, not a folder`, "Watch the folder it is in.");
  }
  for (const root of [paths.home, paths.runs]) {
    const realRoot = await realpath(root).catch(() => root);
    if (inside(path, root) || inside(real, realRoot)) {
      throw invalid(
        `watch folder ${path} is inside ${root}, which agn writes to itself`,
        `Watch a folder outside ${root}.`,
      );
    }
  }
}

function invalid(message: string, hint: string): DaemonError {
  return new DaemonError(message, { code: "schedule-watch-path-invalid", hint });
}

function inside(path: string, root: string): boolean {
  const rel = relative(root, path);
  return rel === "" || (!rel.startsWith(`..${sep}`) && rel !== ".." && !isAbsolute(rel));
}

/** `fs.watch` names the entry relative to the watched folder; any part of it may be hidden. */
function hidden(filename: string): boolean {
  return filename.split(/[\\/]/).some((part) => part.startsWith("."));
}

/**
 * Every entry under `root` that is not hidden, by path: a file with its mtime and size, a folder
 * as `dir`. A folder's own mtime moves when a hidden file is written into it, so it is not
 * recorded. Links are not followed, so a link back up the tree cannot loop. A missing folder is
 * an empty one.
 */
async function snapshot(root: string): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  const walk = async (dir: string): Promise<void> => {
    for (const entry of await entries(dir, dir === root)) {
      if (entry.startsWith(".")) {
        continue;
      }
      const path = join(dir, entry);
      // An entry removed between the listing and this read is a change the next walk sees.
      const info = await lstat(path).catch(() => null);
      if (info === null) {
        continue;
      }
      found.set(path, info.isDirectory() ? "dir" : `${info.mtimeMs}:${info.size}`);
      if (info.isDirectory()) {
        await walk(path);
      }
    }
  };
  await walk(root);
  return found;
}

/** A folder's names; a missing folder lists none, and below the root so does an unreadable one. */
async function entries(dir: string, isRoot: boolean): Promise<string[]> {
  try {
    return await readdir(dir);
  } catch (cause) {
    if (isMissing(cause) || !isRoot) {
      return [];
    }
    throw cause;
  }
}

function differs(before: Map<string, string>, after: Map<string, string>): boolean {
  if (before.size !== after.size) {
    return true;
  }
  for (const [path, stamp] of after) {
    if (before.get(path) !== stamp) {
      return true;
    }
  }
  return false;
}

function isMissing(cause: unknown): boolean {
  const code = errorCode(cause);
  return code === "ENOENT" || code === "ENOTDIR";
}
