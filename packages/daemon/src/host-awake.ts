import type { AwakeState } from "@agnostic/core";

export type AwakeReading = { awake: AwakeState; detail: string };

/** `systemctl show` prints one `UnitFileState=` line per unit, in the order they were named. */
export const SLEEP_TARGETS = ["sleep.target", "suspend.target"] as const;

/**
 * `pmset -g` reports the settings of the power source in use now, so a MacBook on AC can still
 * read `sleep 10` an hour later on battery. `SleepDisabled 1` overrides any `sleep` value.
 */
export function parsePmset(text: string): AwakeReading {
  if (/^\s*SleepDisabled\s+1\b/m.test(text)) {
    return { awake: "always", detail: "pmset SleepDisabled 1" };
  }
  const sleep = /^\s*sleep\s+(\d+)/m.exec(text);
  if (sleep === null) {
    return { awake: "unknown", detail: "pmset printed nothing agn can read" };
  }
  const minutes = Number(sleep[1]);
  if (minutes === 0) {
    return { awake: "always", detail: "pmset sleep 0" };
  }
  return { awake: "may-sleep", detail: `sleeps after ${minutes} min on this power source` };
}

/** Masking both targets is how systemd is told never to sleep; anything else lets it. */
export function parseSleepTargets(text: string): AwakeReading {
  const states = [...text.matchAll(/^UnitFileState=(.*)$/gm)].map((match) => match[1]?.trim());
  if (states.length === 0) {
    return { awake: "unknown", detail: "systemctl printed nothing agn can read" };
  }
  for (const [index, unit] of SLEEP_TARGETS.entries()) {
    const state = states[index];
    if (state !== "masked") {
      return { awake: "may-sleep", detail: `${unit} is ${state || "not reported"}` };
    }
  }
  return { awake: "always", detail: "sleep.target and suspend.target are masked" };
}
