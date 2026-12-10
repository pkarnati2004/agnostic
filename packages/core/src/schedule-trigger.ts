import { CoreError } from "./error.js";

// No zod here: the workspace imports this file through `browser.ts`, and `schedule.ts` builds the
// schemas from these constants, so the page and the daemon read one grammar.

export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export type Trigger =
  | { kind: "daily"; time: string; weekdays: Weekday[] }
  | { kind: "every"; everyMs: number }
  | { kind: "watch"; path: string; quietMs: number; gapMs: number };

const HOUR_MS = 60 * 60_000;

/** `HH:MM`, 00:00 to 23:59: the schema and `agn schedule add --daily` both test against it. */
export const DAILY_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
/** The bounds of an `every` interval, shared by the schema and the CLI flag parser. */
export const EVERY_MIN_MS = 60_000;
export const EVERY_MAX_MS = 24 * HOUR_MS;

export const DEFAULT_QUIET_MS = 30_000;
export const DEFAULT_GAP_MS = 5 * 60_000;

/** All seven is every day; a repeated day would print twice and count twice. */
export function hasRepeatedDay(days: readonly Weekday[]): boolean {
  return new Set(days).size !== days.length;
}

/** The one writer of a trigger's text: the CLI, `agn doctor` and the workspace all print this. */
export function formatTrigger(trigger: Trigger): string {
  switch (trigger.kind) {
    case "daily": {
      if (trigger.weekdays.length === WEEKDAYS.length) {
        return `daily ${trigger.time}`;
      }
      const days = WEEKDAYS.filter((day) => trigger.weekdays.includes(day));
      return `daily ${trigger.time} ${days.join(",")}`;
    }
    case "every":
      return `every ${formatInterval(trigger.everyMs)}`;
    case "watch":
      return `watch ${trigger.path}`;
  }
}

function formatInterval(ms: number): string {
  if (ms % HOUR_MS === 0) {
    return `${ms / HOUR_MS}h`;
  }
  if (ms % 60_000 === 0) {
    return `${ms / 60_000}m`;
  }
  return `${ms / 1_000}s`;
}

/** The trigger flags as typed: `agn schedule add` passes its options, the workspace its fields. */
export type TriggerFlags = {
  daily?: string;
  weekdays?: string;
  every?: string;
  watch?: string;
  quiet?: string;
  gap?: string;
};

type Unit = "s" | "m" | "h";

const UNIT_MS: Record<Unit, number> = { s: 1_000, m: 60_000, h: 60 * 60_000 };
const MIN_WAIT_MS = UNIT_MS.s;
const KINDS = ["daily", "every", "watch"] as const;
type Kind = (typeof KINDS)[number];
const ONE_KIND_HINT = "Pass exactly one of --daily HH:MM, --every <N>m|<N>h or --watch <folder>.";

/**
 * One trigger from the flags, refused with `schedule-trigger-invalid` naming the flag. The watch
 * path is returned as given: only the caller knows the directory it is relative to.
 */
export function parseTriggerFlags(flags: TriggerFlags): Trigger {
  const given = KINDS.filter((kind) => flags[kind] !== undefined);
  if (given.length > 1) {
    const named = given.map((flag) => `--${flag}`).join(" and ");
    throw invalid(`${named} cannot be used together`, `Remove all but one of ${named}.`);
  }
  const [kind] = given;
  refuseStray(flags, kind);
  if (kind === undefined) {
    throw invalid("a schedule needs a trigger", ONE_KIND_HINT);
  }
  switch (kind) {
    case "daily":
      return daily(flags.daily ?? "", flags.weekdays);
    case "every":
      return { kind: "every", everyMs: every(flags.every ?? "") };
    case "watch":
      return watch(flags.watch ?? "", flags.quiet, flags.gap);
  }
}

/** `30s`, `5m`, `1h` in milliseconds, for the units the caller allows. */
export function parseDuration(text: string, units: readonly Unit[]): number {
  const match = /^(\d+)([smh])$/.exec(text);
  const unit = units.find((allowed) => allowed === match?.[2]);
  if (match === null || unit === undefined) {
    const problem = match === null ? "is not a duration" : `is not in ${units.join(" or ")}`;
    throw invalid(
      `"${text}" ${problem}`,
      `Write a whole number followed by ${units.join(", ")}, as in 10${units[0] ?? "m"}.`,
    );
  }
  return Number(match[1]) * UNIT_MS[unit];
}

/** A flag that belongs to another trigger would be dropped without a word, so it is refused. */
function refuseStray(flags: TriggerFlags, kind: Kind | undefined): void {
  const owner: Record<"weekdays" | "quiet" | "gap", Kind> = {
    weekdays: "daily",
    quiet: "watch",
    gap: "watch",
  };
  for (const [flag, belongs] of Object.entries(owner)) {
    if (flags[flag as keyof typeof owner] !== undefined && belongs !== kind) {
      throw invalid(
        `--${flag} only applies to --${belongs}`,
        `Remove --${flag}, or pass --${belongs} <value>.`,
      );
    }
  }
}

function daily(time: string, weekdays: string | undefined): Trigger {
  if (!DAILY_TIME_PATTERN.test(time)) {
    throw invalid(`--daily ${time} is not a time`, "Write the time as HH:MM, as in 08:30.");
  }
  return {
    kind: "daily",
    time,
    weekdays: weekdays === undefined ? [...WEEKDAYS] : days(weekdays),
  };
}

function days(text: string): Weekday[] {
  const hint = `List days from ${WEEKDAYS.join(",")}, separated by commas.`;
  const parsed = text.split(",").map((day) => {
    const weekday = WEEKDAYS.find((known) => known === day.trim());
    if (weekday === undefined) {
      throw invalid(`--weekdays: "${day}" is not a weekday`, hint);
    }
    return weekday;
  });
  if (hasRepeatedDay(parsed)) {
    throw invalid(`--weekdays ${text} lists a day twice`, hint);
  }
  return parsed;
}

function every(text: string): number {
  // No zero check here: 0m gets the range message, which names the bounds.
  const ms = flagDuration("every", text, ["m", "h"], { refuseZero: false });
  if (ms < EVERY_MIN_MS || ms > EVERY_MAX_MS) {
    throw invalid(
      `--every ${text} is outside 1m to 24h`,
      "Pick an interval from 1m to 24h, or use --daily HH:MM for a daily run.",
    );
  }
  return ms;
}

function watch(path: string, quiet: string | undefined, gap: string | undefined): Trigger {
  if (path === "") {
    throw invalid("--watch needs a folder", "Pass the folder to watch, as in --watch ./inbox.");
  }
  const quietMs = quiet === undefined ? DEFAULT_QUIET_MS : flagDuration("quiet", quiet, ["s", "m"]);
  const gapMs = gap === undefined ? DEFAULT_GAP_MS : flagDuration("gap", gap, ["m", "h"]);
  return { kind: "watch", path, quietMs, gapMs };
}

/** parseDuration, with the flag named and, unless told not to, a zero refused: the floor is 1s. */
function flagDuration(
  flag: string,
  text: string,
  units: readonly Unit[],
  { refuseZero }: { refuseZero: boolean } = { refuseZero: true },
): number {
  let ms: number;
  try {
    ms = parseDuration(text, units);
  } catch (cause) {
    if (!(cause instanceof CoreError)) {
      throw cause;
    }
    throw invalid(`--${flag}: ${cause.message}`, cause.hint);
  }
  if (refuseZero && ms < MIN_WAIT_MS) {
    throw invalid(`--${flag} ${text} is zero`, "Pass a duration of at least 1s.");
  }
  return ms;
}

function invalid(message: string, hint: string | undefined): CoreError {
  return new CoreError(message, {
    code: "schedule-trigger-invalid",
    ...(hint === undefined ? {} : { hint }),
  });
}
