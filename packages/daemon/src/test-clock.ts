import type { Clock, ClockTimer } from "./clock.js";

// Not part of the package's exports: the clock a scheduler test moves by hand.
export type FakeClock = Clock & {
  /**
   * Moves time forward, running each timer that comes due in order. A callback that returns a
   * promise is awaited before the next timer is looked at, so a fire settles inside the advance.
   */
  advance(ms: number): Promise<void>;
  /** How many timers are armed and not yet run. */
  pending(): number;
};

type Pending = { at: number; seq: number; fn: () => void };

export function fakeClock(start: Date): FakeClock {
  let now = start.getTime();
  let seq = 0;
  const timers = new Map<number, Pending>();
  const nextDue = (end: number): Pending | undefined =>
    [...timers.values()]
      .filter((timer) => timer.at <= end)
      .sort((a, b) => a.at - b.at || a.seq - b.seq)[0];
  return {
    now: () => new Date(now),
    setTimeout: (fn, ms): ClockTimer => {
      seq += 1;
      timers.set(seq, { at: now + Math.max(0, ms), seq, fn });
      return seq;
    },
    clearTimeout: (timer) => {
      if (typeof timer === "number") {
        timers.delete(timer);
      }
    },
    pending: () => timers.size,
    advance: async (ms) => {
      const end = now + ms;
      for (let due = nextDue(end); due !== undefined; due = nextDue(end)) {
        timers.delete(due.seq);
        now = Math.max(now, due.at);
        const result: unknown = due.fn();
        await result;
      }
      now = end;
      await new Promise((settled) => setImmediate(settled));
    },
  };
}
