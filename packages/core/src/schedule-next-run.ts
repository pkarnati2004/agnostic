import type { Trigger, Weekday } from "./schedule-trigger.js";

// `Date.getDay()` order: Sunday is 0.
const BY_DAY: readonly Weekday[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/**
 * When a trigger next fires after `from`, in the process's local time zone, so a `daily 08:30`
 * stays at 08:30 across a DST change. A watch has no time of its own: null.
 */
export function nextRun(trigger: Trigger, from: Date): Date | null {
  switch (trigger.kind) {
    case "every":
      // Elapsed milliseconds, not wall-clock hours: an interval is the same length on a DST day.
      return new Date(from.getTime() + trigger.everyMs);
    case "daily":
      return nextDaily(trigger.time, trigger.weekdays, from);
    case "watch":
      return null;
  }
}

/**
 * The first allowed day's `HH:MM` strictly after `from`. `new Date(y, m, d, hh, mm)` decides the
 * DST edges: a time skipped by spring-forward lands an hour later, and a time that occurs twice
 * on fall-back is its first occurrence, so the slot after it is the next day's.
 */
function nextDaily(time: string, weekdays: readonly Weekday[], from: Date): Date {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  const allowed = new Set(weekdays.map((day) => BY_DAY.indexOf(day)));
  // Eight days: today's slot may have passed and today may be the only allowed weekday.
  for (let offset = 0; offset <= 7; offset += 1) {
    const day = from.getDate() + offset;
    const at = new Date(from.getFullYear(), from.getMonth(), day, hours, minutes);
    if (at.getTime() > from.getTime() && allowed.has(at.getDay())) {
      return at;
    }
  }
  // TriggerSchema requires at least one weekday, so one of the eight days above matches.
  throw new Error(`no day in the next week matches ${weekdays.join(",")}`);
}
