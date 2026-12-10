import { describe, expect, it } from "vitest";
import { REPO } from "../test/workspace-fixture";
import { bot, FILES, LINEAR } from "./connection-fixture";
import { connectionSummary } from "./connection-lines";

describe("connectionSummary", () => {
  it("prints a remote that reaches every repo and names one unset secret", () => {
    expect(connectionSummary(LINEAR, [bot("daily", ["linear"])], [REPO])).toEqual({
      transport: "remote · https://mcp.linear.app/mcp",
      repos: "all repos",
      repoNames: [],
      secrets: "$LINEAR not set",
      usedBy: "daily",
      delivery: "none yet",
    });
  });

  it("prints a command with its args, its repos by name, and - where nothing applies", () => {
    expect(connectionSummary(FILES, [bot("daily", ["linear"])], [REPO])).toEqual({
      transport: "stdio · npx -y server",
      repos: "1 repo",
      repoNames: ["petal"],
      secrets: "-",
      usedBy: "-",
      delivery: "none yet",
    });
  });

  it("counts repos, names an unknown id as itself, and says no repos for an empty list", () => {
    const two = connectionSummary({ ...FILES, repos: ["r1", "r9"] }, [], [REPO]);
    expect(two.repos).toBe("2 repos");
    expect(two.repoNames).toEqual(["petal", "r9"]);
    expect(connectionSummary({ ...FILES, repos: [] }, [], []).repos).toBe("no repos");
  });

  it("prints set and not set as the daemon answers, never more", () => {
    const row = {
      ...LINEAR,
      secrets: [
        { name: "LINEAR", set: true },
        { name: "OTHER", set: false },
      ],
    };
    expect(connectionSummary(row, [], []).secrets).toBe("$LINEAR set, $OTHER not set");
  });

  it("lists every bot that names it and each harness it is available to", () => {
    const row = {
      ...LINEAR,
      delivery: [
        { harness: "claude-code", available: true },
        { harness: "codex", available: false },
      ],
    };
    const summary = connectionSummary(row, [bot("a", ["linear"]), bot("b", ["linear"])], []);
    expect(summary.usedBy).toBe("a, b");
    expect(summary.delivery).toBe("Claude Code");
    const none = { ...row, delivery: [{ harness: "codex", available: false }] };
    expect(connectionSummary(none, [], []).delivery).toBe("none available");
  });

  it("draws a URL as scheme, host and path, without userinfo, query or fragment", () => {
    const row = { ...LINEAR, url: "https://me:hunter2@mcp.example.com/mcp?api_key=abc123#frag" };
    expect(connectionSummary(row, [], []).transport).toBe("remote · https://mcp.example.com/mcp");
  });

  it("trims any scheme the same way, and cuts text that is not a URL at its query", () => {
    const row = { ...LINEAR, url: "mcp://me:hunter2@host/mcp?api_key=abc123" };
    expect(connectionSummary(row, [], []).transport).toBe("remote · mcp://host/mcp");
    const bare = { ...LINEAR, url: "not a url?token=abc" };
    expect(connectionSummary(bare, [], []).transport).toBe("remote · not a url");
  });

  it("draws an arg that looks like a secret as … and every other arg as given", () => {
    const row = { ...FILES, args: ["--token", "ghp_abcdef", "--port", "8080"] };
    expect(connectionSummary(row, [], []).transport).toBe("stdio · npx --token … --port 8080");
  });
});
