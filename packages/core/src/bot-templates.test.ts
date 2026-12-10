import { describe, expect, it } from "vitest";
import { parseBotFile } from "./bot-file.js";
import { BOT_TEMPLATE_NAMES, BOT_TEMPLATES } from "./bot-templates.js";
import { LimitsSchema } from "./limits.js";

const FIRST_LINES = {
  "coding-lead":
    "You are the coding lead for this repo. The request is the Spec section of this prompt.",
  "daily-brief":
    "Write the user's daily brief. Read, do not change: what you need is in this prompt and the memory folder, and the brief is your final message.",
  "inbox-sorter":
    "Sort the memory inbox. Read everything, change nothing: the sorted list is your final message.",
};

// A relaxed-approval flag, a harness's tool names, and the harnesses a template could be tempted to name.
const FORBIDDEN = [
  "--dangerously",
  "Bash",
  "WebFetch",
  "apply_patch",
  "mcp__",
  "claude",
  "codex",
  "gemini",
  "cursor",
  "copilot",
  "opencode",
];

describe("BOT_TEMPLATES", () => {
  it("names the three templates in the order of BOT_TEMPLATE_NAMES", () => {
    expect([...BOT_TEMPLATE_NAMES]).toEqual(Object.keys(BOT_TEMPLATES));
  });

  for (const name of BOT_TEMPLATE_NAMES) {
    it(`${name} parses at the restrictive defaults with one run at a time`, () => {
      const bot = parseBotFile(BOT_TEMPLATES[name], "/m/bots/x.md", "x");
      expect(bot.profile).toBe("recommended");
      expect(bot.connections).toEqual([]);
      expect(bot.limits).toEqual({ ...LimitsSchema.parse({}), maxRunning: 1 });
      expect(bot.instructions.split("\n")[0]).toBe(FIRST_LINES[name]);
    });

    it(`${name} names no harness, no tool and no relaxed-approval flag`, () => {
      const text = BOT_TEMPLATES[name].toLowerCase();
      for (const word of FORBIDDEN) {
        expect(text).not.toContain(word.toLowerCase());
      }
    });
  }
});
