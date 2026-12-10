import type { WatchFn } from "./schedule-watch.js";

// Not part of the package's exports: an `fs.watch` stand-in whose events the test sends itself,
// so a scheduler test does not wait on the OS to deliver them (FSEvents stalls on a sleeping Mac).
type Listener = Parameters<WatchFn>[2];

export type FakeWatch = {
  watch: WatchFn;
  counts: { opened: number; closed: number };
  /** Calls the listener of every open watch on `path`, as `fs.watch` would for one change. */
  emit(path: string, event: string, filename: string | null): void;
};

export function fakeWatch(): FakeWatch {
  const counts = { opened: 0, closed: 0 };
  const watchers = new Map<string, Set<Listener>>();
  const watch: WatchFn = (path, _options, listener) => {
    const open = watchers.get(path) ?? new Set<Listener>();
    watchers.set(path, open);
    // A listener can be opened twice on one path; each watch removes only its own entry.
    const entry: Listener = (event, filename) => listener(event, filename);
    open.add(entry);
    counts.opened += 1;
    let closed = false;
    const watcher = {
      close: () => {
        if (!closed) {
          closed = true;
          counts.closed += 1;
          open.delete(entry);
        }
      },
      on: () => watcher,
    };
    return watcher;
  };
  return {
    watch,
    counts,
    emit: (path, event, filename) => {
      const open = watchers.get(path);
      // A path never watched is a mistake in the test; a closed watch hears nothing, as in fs.
      if (open === undefined) {
        throw new Error(`no watch was opened on ${path}`);
      }
      for (const listener of [...open]) {
        listener(event, filename);
      }
    },
  };
}
