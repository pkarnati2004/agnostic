import { describe, expect, it } from "vitest";
import { parseBotFile } from "./bot-file.js";
import { ConfigError } from "./error.js";

const FILE = "/memory/bots/daily.md";

function rejection(text: string): ConfigError {
  try {
    parseBotFile(text, FILE, "daily");
  } catch (error) {
    if (error instanceof ConfigError) {
      return error;
    }
    throw error;
  }
  throw new Error("expected parseBotFile to throw");
}

function frontMatter(line: string): string {
  return `---\n${line}\n---\nSay hello.\n`;
}

describe("parseBotFile refusals by key", () => {
  const cases: [string, string, string][] = [
    ["a wrong key spelling", "permission_mode: full", "permission_mode"],
    ["a non-number maxRunning", "maxRunning: two", "maxRunning"],
    ["a negative maxRunning", "maxRunning: -1", "maxRunning"],
    ["an unknown top-level key", "tools: [Bash]", "tools"],
    ["repos that is not all", "repos: some", "repos"],
    ["repos with a bad id", "repos: [nope]", "repos"],
    ["an empty profile", 'profile: ""', "profile"],
    ["a non-string profile", "profile: [codex]", "profile"],
    ["a bad permissionMode", "permissionMode: yolo", "permissionMode"],
    ["a non-boolean allowIgnoreBudget", "allowIgnoreBudget: yes please", "allowIgnoreBudget"],
    ["a non-boolean allowSkipTests", "allowSkipTests: 1", "allowSkipTests"],
    ["a non-boolean allowPush", 'allowPush: "true"', "allowPush"],
    ["a non-boolean allowPr", "allowPr: maybe", "allowPr"],
    ["a bad connection name", "connections: ['../x']", "connections"],
    ["connections that is not a list", "connections: linear", "connections"],
  ];

  it.each(cases)("%s names the file and the key", (_label, line, key) => {
    const error = rejection(frontMatter(line));
    expect(error.code).toBe("bot-file-invalid");
    expect(error.message).toContain(FILE);
    expect(error.message).toContain(key);
  });

  it("refuses front matter that is a list, not a mapping", () => {
    expect(rejection("---\n- a\n- b\n---\nSay hello.\n").code).toBe("bot-file-invalid");
  });
});

describe("parseBotFile refusals by shape", () => {
  it("refuses an empty body and a blank one", () => {
    for (const text of [
      "---\n---\n",
      "---\nprofile: codex\n---",
      "---\nprofile: codex\n---\n\n  \n",
    ]) {
      const error = rejection(text);
      expect(error.code).toBe("bot-file-invalid");
      expect(error.message).toContain(FILE);
      expect(error.message).toContain("body");
    }
  });

  it("refuses a file without an opening fence", () => {
    const error = rejection("Say hello.\n");
    expect(error.code).toBe("bot-file-invalid");
    expect(error.message).toContain(FILE);
    expect(error.message).toContain("---");
  });

  it("refuses an opening fence that is not on the first line", () => {
    expect(rejection("\n---\n---\nSay hello.\n").code).toBe("bot-file-invalid");
  });

  it("refuses an empty file", () => {
    expect(rejection("").code).toBe("bot-file-invalid");
  });

  it("refuses a missing closing fence", () => {
    const error = rejection("---\nprofile: codex\nSay hello.\n");
    expect(error.code).toBe("bot-file-invalid");
    expect(error.message).toContain(FILE);
    expect(error.message).toContain("closing");
  });

  it("refuses invalid yaml and names the file", () => {
    const error = rejection("---\nprofile: [\n---\nSay hello.\n");
    expect(error.code).toBe("bot-file-invalid");
    expect(error.message).toContain(FILE);
    expect(error.message).toContain("yaml");
  });

  it("carries the file on the error", () => {
    expect(rejection("Say hello.\n").file).toBe(FILE);
  });
});

describe("parseBotFile hints", () => {
  const allowed =
    "profile, connections, repos, maxRunning, permissionMode, allowIgnoreBudget, " +
    "allowSkipTests, allowPush, allowPr";
  const cases: [string, string, string][] = [
    ["no opening fence", "Say hello.\n", "Start the file with a --- line"],
    ["no closing fence", "---\nprofile: codex\n", "Close the settings with a second --- line"],
    ["an empty body", "---\nprofile: codex\n---\n", "Write the instructions below the closing ---"],
    ["invalid yaml", "---\nprofile: [\n---\nGo.\n", `Allowed keys: ${allowed}.`],
    ["an unknown key", "---\ntools: [Bash]\n---\nGo.\n", `Allowed keys: ${allowed}.`],
    ["a bad value", "---\nmaxRunning: two\n---\nGo.\n", `Allowed keys: ${allowed}.`],
  ];

  it.each(cases)("%s says what to do next", (_label, text, hint) => {
    expect(rejection(text).hint).toContain(hint);
  });
});
