import type { BotEditRequest, BotRow, PermissionMode } from "@agnostic/core";

/** The bot form as typed: Max running stays text until a save reads it as a number. */
export type BotForm = {
  name: string;
  profile: string;
  connections: string[];
  repos: "all" | string[];
  maxRunning: string;
  permissionMode: PermissionMode;
  allowIgnoreBudget: boolean;
  allowSkipTests: boolean;
  allowPush: boolean;
  allowPr: boolean;
  instructions: string;
};

export function formFromBot(bot: BotRow): BotForm {
  const { limits } = bot;
  return {
    name: bot.name,
    profile: bot.profile,
    connections: [...bot.connections],
    repos: limits.repos === "all" ? "all" : [...limits.repos],
    maxRunning: String(limits.maxRunning),
    permissionMode: limits.permissionMode,
    allowIgnoreBudget: limits.allowIgnoreBudget,
    allowSkipTests: limits.allowSkipTests,
    allowPush: limits.allowPush,
    allowPr: limits.allowPr,
    instructions: bot.instructions,
  };
}

/** A new bot starts at the defaults `LimitsSchema` and the bot template write; the page cannot
 * import the schema, so a test holds the two in step. */
export function blankBotForm(): BotForm {
  return {
    name: "",
    profile: "recommended",
    connections: [],
    repos: "all",
    maxRunning: "2",
    permissionMode: "default",
    allowIgnoreBudget: false,
    allowSkipTests: false,
    allowPush: false,
    allowPr: false,
    instructions: "",
  };
}

const WHOLE = /^\d+$/;

/**
 * The body `PUT /bots/:name` and `POST /bots` take. Every key the form shows is sent: the daemon
 * fills a default for an absent one, which would reset a field the user did not touch.
 */
export function editRequest(form: BotForm): { body: BotEditRequest } | { problem: string } {
  const maxRunning = form.maxRunning.trim();
  if (!WHOLE.test(maxRunning)) {
    return { problem: "Max running must be a whole number, 0 or more." };
  }
  if (form.instructions.trim() === "") {
    return { problem: "Write the instructions the bot runs with." };
  }
  return {
    body: {
      profile: form.profile,
      connections: form.connections,
      limits: {
        repos: form.repos,
        maxRunning: Number(maxRunning),
        permissionMode: form.permissionMode,
        allowIgnoreBudget: form.allowIgnoreBudget,
        allowSkipTests: form.allowSkipTests,
        allowPush: form.allowPush,
        allowPr: form.allowPr,
      },
      instructions: form.instructions,
    },
  };
}

/** Whether the form says something the file does not; the order of checked boxes is not a change. */
export function isDirty(form: BotForm, bot: BotRow): boolean {
  return comparable(form) !== comparable(formFromBot(bot));
}

function comparable(form: BotForm): string {
  return JSON.stringify({
    ...form,
    connections: [...form.connections].sort(),
    repos: form.repos === "all" ? "all" : [...form.repos].sort(),
  });
}
