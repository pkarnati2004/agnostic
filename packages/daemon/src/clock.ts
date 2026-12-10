/** Whatever the clock's `setTimeout` returns; only its own `clearTimeout` reads it. */
export type ClockTimer = unknown;

/** The scheduler's time and timers, so a test can move time without waiting for it. */
export type Clock = {
  now(): Date;
  setTimeout(fn: () => void, ms: number): ClockTimer;
  clearTimeout(timer: ClockTimer): void;
};

export const realClock: Clock = {
  now: () => new Date(),
  setTimeout: (fn, ms) => {
    // Unref'd, as the catalog check's are: a timer armed for later never keeps the process alive.
    const timer = setTimeout(fn, ms);
    timer.unref();
    return timer;
  },
  // Only this clock's own `setTimeout` made the timer it is handed back.
  clearTimeout: (timer) => clearTimeout(timer as NodeJS.Timeout),
};
