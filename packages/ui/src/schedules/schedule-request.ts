import type { AddScheduleRequest } from "@agnostic/core";
import {
  CoreError,
  parseTriggerFlags,
  type TriggerFlags,
  WEEKDAYS,
  type Weekday,
} from "@agnostic/core/browser";

export type ScheduleForm = {
  bot: string;
  kind: "daily" | "every" | "watch";
  time: string;
  weekdays: Weekday[];
  catchUp: boolean;
  every: string;
  everyUnit: "m" | "h";
  watch: string;
  quiet: string;
  gap: string;
  repo: string | null;
  prompt: string;
};

export function blankScheduleForm(bot: string): ScheduleForm {
  return {
    bot,
    kind: "daily",
    time: "",
    weekdays: [...WEEKDAYS],
    catchUp: false,
    every: "",
    everyUnit: "h",
    watch: "",
    quiet: "",
    gap: "",
    repo: null,
    prompt: "",
  };
}

/**
 * The body `agn schedule add` would send for the same fields. The trigger goes through the CLI's
 * own flag parser, so a refusal names the flag the way the terminal does; it throws `CoreError`.
 */
export function scheduleRequest(form: ScheduleForm): AddScheduleRequest {
  const trigger = parseTriggerFlags(triggerFlags(form));
  // The daemon resolves a relative path against its own folder, which the page cannot know.
  if (trigger.kind === "watch" && !trigger.path.startsWith("/")) {
    throw new CoreError(`watch path ${trigger.path} is not absolute`, {
      code: "schedule-watch-path-invalid",
      hint: "Pass the folder's full path.",
    });
  }
  const prompt = form.prompt.trim();
  return {
    bot: form.bot,
    trigger,
    ...(trigger.kind === "daily" && form.catchUp ? { catchUp: true } : {}),
    ...(form.repo === null ? {} : { repo: form.repo }),
    ...(prompt === "" ? {} : { prompt }),
  };
}

function triggerFlags(form: ScheduleForm): TriggerFlags {
  switch (form.kind) {
    case "daily": {
      if (form.time.trim() === "") {
        throw required("Time is required", "Write the time as HH:MM, as in 08:30.");
      }
      if (form.weekdays.length === 0) {
        throw new CoreError("a daily schedule needs at least one weekday", {
          code: "schedule-trigger-invalid",
          hint: "Check one or more days.",
        });
      }
      // All seven is the flag left out, which is how the CLI writes every day.
      const days = WEEKDAYS.filter((day) => form.weekdays.includes(day));
      return {
        daily: form.time.trim(),
        ...(days.length === WEEKDAYS.length ? {} : { weekdays: days.join(",") }),
      };
    }
    case "every":
      if (form.every.trim() === "") {
        throw required("Count is required", "Write a whole number of minutes or hours.");
      }
      return { every: `${form.every.trim()}${form.everyUnit}` };
    case "watch":
      return {
        watch: form.watch.trim(),
        ...optional("quiet", form.quiet),
        ...optional("gap", form.gap),
      };
  }
}

/** A blank field the grammar would name by its flag, named here by the field instead. */
function required(message: string, hint: string): CoreError {
  return new CoreError(message, { code: "schedule-trigger-invalid", hint });
}

/** A blank field is the flag left out, which takes the grammar's default. */
function optional(flag: "quiet" | "gap", text: string): TriggerFlags {
  const value = text.trim();
  return value === "" ? {} : { [flag]: value };
}
