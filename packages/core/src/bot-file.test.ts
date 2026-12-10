import { describe, expect, it } from "vitest";
import {
  type BotDefinition,
  BotNameSchema,
  botFilePath,
  formatBotFile,
  parseBotFile,
  unknownConnections,
} from "./bot-file.js";
import { BOT_TEMPLATE } from "./bot-templates.js";
import type { Connection } from "./connection.js";

const FILE = "/memory/bots/daily.md";

const EXAMPLE = `---
profile: recommended           # a profile id, a harness id, or recommended
connections: [linear]          # names from agn connect list
repos: all                     # or a list of repo ids from agn repos
maxRunning: 2
permissionMode: default        # default | edits | full; the most agn will launch with
allowIgnoreBudget: false
allowSkipTests: false
allowPush: false
allowPr: false
---
Read the memory inbox and summarize what is new in one file.
`;

const DEFAULT_LIMITS = {
  repos: "all",
  maxRunning: 2,
  permissionMode: "default",
  allowIgnoreBudget: false,
  allowSkipTests: false,
  allowPush: false,
  allowPr: false,
};

function connection(name: string): Connection {
  return { name, kind: "remote", url: "https://example.com/mcp", headers: {}, repos: [] };
}

function botWith(connections: string[]): BotDefinition {
  return { ...parseBotFile(EXAMPLE, FILE, "daily"), connections };
}

describe("parseBotFile", () => {
  it("reads the documented example with every default filled", () => {
    expect(parseBotFile(EXAMPLE, FILE, "daily")).toEqual({
      name: "daily",
      file: FILE,
      profile: "recommended",
      connections: ["linear"],
      limits: DEFAULT_LIMITS,
      instructions: "Read the memory inbox and summarize what is new in one file.",
    });
  });

  it("fills every default when the front matter is empty", () => {
    expect(parseBotFile("---\n---\nSay hello.\n", FILE, "daily")).toEqual({
      name: "daily",
      file: FILE,
      profile: "recommended",
      connections: [],
      limits: DEFAULT_LIMITS,
      instructions: "Say hello.",
    });
  });

  it("fills the keys the front matter leaves out", () => {
    const bot = parseBotFile("---\nprofile: codex\nmaxRunning: 5\n---\nGo.\n", FILE, "daily");
    expect(bot.profile).toBe("codex");
    expect(bot.limits).toEqual({ ...DEFAULT_LIMITS, maxRunning: 5 });
    expect(bot.connections).toEqual([]);
  });

  it("reads a repo id list and the other permission modes", () => {
    const text = "---\nrepos: [abcdefgh23, zzzzzzzzz2]\npermissionMode: full\n---\nGo.\n";
    const { limits } = parseBotFile(text, FILE, "daily");
    expect(limits.repos).toEqual(["abcdefgh23", "zzzzzzzzz2"]);
    expect(limits.permissionMode).toBe("full");
  });

  it("trims the body at both ends and keeps inner blank lines", () => {
    const bot = parseBotFile("---\n---\n\n\nOne.\n\nTwo.  \n\n", FILE, "daily");
    expect(bot.instructions).toBe("One.\n\nTwo.");
  });

  it("reads a file saved with CRLF line endings", () => {
    const text = "---\r\nprofile: codex\r\nmaxRunning: 3\r\n---\r\nOne.\r\nTwo.\r\n";
    const bot = parseBotFile(text, FILE, "daily");
    expect(bot.profile).toBe("codex");
    expect(bot.limits.maxRunning).toBe(3);
    expect(bot.instructions).toBe("One.\nTwo.");
  });

  it("keeps the indentation of the first body line", () => {
    const bot = parseBotFile("---\n---\n\n    npm test\nThen report.\n", FILE, "daily");
    expect(bot.instructions).toBe("    npm test\nThen report.");
  });

  it("keeps a --- line inside the body", () => {
    const bot = parseBotFile("---\n---\nAbove.\n---\nBelow.\n", FILE, "daily");
    expect(bot.instructions).toBe("Above.\n---\nBelow.");
  });

  it("uses the name and file it is given", () => {
    const bot = parseBotFile(EXAMPLE, "/elsewhere/x.md", "other");
    expect(bot.name).toBe("other");
    expect(bot.file).toBe("/elsewhere/x.md");
  });
});

describe("BOT_TEMPLATE", () => {
  it("parses with every default and a two-line body", () => {
    const bot = parseBotFile(BOT_TEMPLATE, FILE, "daily");
    expect(bot.profile).toBe("recommended");
    expect(bot.connections).toEqual([]);
    expect(bot.limits).toEqual(DEFAULT_LIMITS);
    expect(bot.instructions.split("\n")).toHaveLength(2);
  });
});

describe("formatBotFile", () => {
  const front = {
    profile: "claude-code",
    connections: ["linear", "github"],
    repos: ["abcdefgh23"],
    maxRunning: 1,
    permissionMode: "edits" as const,
    allowIgnoreBudget: true,
    allowSkipTests: true,
    allowPush: true,
    allowPr: true,
  };

  function roundTrip(instructions: string): BotDefinition {
    return parseBotFile(formatBotFile(front, instructions), FILE, "daily");
  }

  it("round-trips every key", () => {
    const bot = roundTrip("Line one.");
    const { profile, connections, ...limits } = front;
    expect(bot).toEqual({
      name: "daily",
      file: FILE,
      profile,
      connections,
      limits,
      instructions: "Line one.",
    });
  });

  it("round-trips a body with ## headings and --- lines", () => {
    const instructions = "Intro.\n\n## A heading\nLine two.\n---\n## Another\nEnd.";
    expect(roundTrip(instructions).instructions).toBe(instructions);
  });

  it("round-trips a body whose first line is indented", () => {
    const instructions = "    git status\n    git diff\nSummarize the output.";
    expect(roundTrip(instructions).instructions).toBe(instructions);
  });

  it("drops trailing whitespace around the body and keeps the text", () => {
    expect(roundTrip("Text.  \n\n\n").instructions).toBe("Text.");
  });

  it("writes an empty front matter for no keys", () => {
    expect(formatBotFile({}, "Say hello.")).toBe("---\n---\nSay hello.\n");
  });

  it("fills defaults for the keys it leaves out", () => {
    const bot = parseBotFile(formatBotFile({ profile: "codex" }, "Go."), FILE, "daily");
    expect(bot.profile).toBe("codex");
    expect(bot.limits).toEqual(DEFAULT_LIMITS);
  });
});

describe("unknownConnections", () => {
  it("is empty when the bot asks for none", () => {
    expect(unknownConnections(botWith([]), [connection("linear")])).toEqual([]);
  });

  it("is empty when every name exists", () => {
    const known = [connection("linear"), connection("github")];
    expect(unknownConnections(botWith(["github", "linear"]), known)).toEqual([]);
  });

  it("names what no connection has, in file order", () => {
    const bot = botWith(["github", "linear", "sentry"]);
    expect(unknownConnections(bot, [connection("linear")])).toEqual(["github", "sentry"]);
  });

  it("names every connection when none exist", () => {
    expect(unknownConnections(botWith(["b", "a"]), [])).toEqual(["b", "a"]);
  });
});

describe("botFilePath", () => {
  it("is <root>/bots/<name>.md", () => {
    expect(botFilePath("/memory", "daily")).toBe("/memory/bots/daily.md");
  });

  it("uses a name that BotNameSchema accepts as one path segment", () => {
    expect(BotNameSchema.safeParse("daily-2_x").success).toBe(true);
  });

  it("BotNameSchema refuses names that are not one safe path segment", () => {
    for (const name of ["../x", "a/b", "", ".hidden", "-x", "a b", "x".repeat(65)]) {
      expect(BotNameSchema.safeParse(name).success).toBe(false);
    }
  });
});
