// Pick 2: "Success text is the daemon's JSON, pretty-printed." These tests prove the text a tool
// answers with is byte-identical to what the matching CLI command prints under --json, against the
// same stub client. agn_status and agn_task compose more than one daemon call into one object that
// no single CLI command prints, so those two are checked against writeJson directly instead - the
// same function --json calls, applied to the value the tool composes from the stub's answers.
import type {
  DaemonClient,
  ProfilesResponse,
  QueueResponse,
  RecommendResponse,
  RepoListRow,
  Task,
  UsageResponse,
  UsageSum,
} from "@agnostic/core";
import { handleRequest, tools } from "@agnostic/mcp";
import { describe, expect, it } from "vitest";
import { profilesCommand } from "../commands/profiles.js";
import { queueCommand } from "../commands/queue.js";
import { recommendCommand } from "../commands/recommend.js";
import { usageCommand } from "../commands/usage.js";
import { writeJson } from "../context.js";
import { createTestContext } from "../test-context.js";
import { cliBackend } from "./backend.js";

const REPO: RepoListRow = {
  id: "r7k2m4pqrs",
  path: "/work/api",
  kind: "git",
  name: "api",
  addedAt: "2026-09-11T10:00:00.000Z",
  status: "active",
  testCommand: null,
  pathPresent: true,
};

const TASK: Task = {
  id: "t3n9v2wxyz",
  repoId: REPO.id,
  title: "add a --verbose flag",
  prompt: "add a --verbose flag",
  profileId: "claude-code:default:native",
  worktreePath: "/w/one",
  branch: "agn/flag",
  status: "running",
  origin: "agn",
  baseCommit: null,
  compareId: null,
  bot: null,
  startedBy: null,
  createdAt: "2026-09-11T10:00:00.000Z",
  updatedAt: "2026-09-11T10:00:00.000Z",
};

const USAGE: UsageSum = {
  tokens: 12,
  tokensInput: 8,
  tokensOutput: 4,
  tokensCacheRead: 0,
  tokensCacheWrite: 0,
  costUsd: null,
};

function cliOf(client: Partial<DaemonClient>) {
  return createTestContext({ client, cwd: "/work" });
}

/** The text of a `tools/call` answer, as `agn mcp` would write it for this client. */
async function mcpText(name: string, args: unknown, client: Partial<DaemonClient>) {
  const server = { version: "0.0.0", tools, refuse: () => null, reportInternal: () => undefined };
  const request = { id: 1, method: "tools/call", params: { name, arguments: args } };
  const frame = await handleRequest(server, cliBackend(cliOf(client).ctx), request);
  const { result } = JSON.parse(frame) as { result: { content: [{ text: string }] } };
  return result.content[0].text;
}

/** What `--json` prints for a value: the lines writeJson writes, joined. */
function jsonText(value: unknown): string {
  const out: string[] = [];
  writeJson({ out: (line) => out.push(line), err: () => undefined }, value);
  return out.join("\n");
}

describe("agn_profiles matches agn profiles --json", () => {
  it("prints the same bytes", async () => {
    const response: ProfilesResponse = { profiles: [], detectedAt: "2026-09-11T10:00:00.000Z" };
    const client = { profiles: () => Promise.resolve(response) };
    const cli = cliOf(client);
    cli.ctx.json = true;
    await profilesCommand(cli.ctx).parseAsync([], { from: "user" });
    const text = await mcpText("agn_profiles", {}, client);
    expect(text).toBe(cli.out.join("\n"));
  });
});

describe("agn_queue matches agn queue --json", () => {
  it("prints the same bytes", async () => {
    const response: QueueResponse = {
      rows: [{ kind: "question", task: { ...TASK, status: "waiting", worktreePresent: true } }],
      cursor: 4,
    };
    const client = { queue: () => Promise.resolve(response) };
    const cli = cliOf(client);
    cli.ctx.json = true;
    await queueCommand(cli.ctx).parseAsync([], { from: "user" });
    const text = await mcpText("agn_queue", {}, client);
    expect(text).toBe(cli.out.join("\n"));
  });
});

describe("agn_recommend matches agn recommend --json", () => {
  it("prints the same bytes for the same resolved repo and prompt", async () => {
    const response: RecommendResponse = { recommendation: { taskClass: {} } as never };
    const client = {
      listRepos: () => Promise.resolve({ repos: [REPO], cursor: 1 }),
      recommend: () => Promise.resolve(response),
    };
    const cli = cliOf(client);
    cli.ctx.json = true;
    await recommendCommand(cli.ctx).parseAsync(["fix the auth test", "--repo", "r7k"], {
      from: "user",
    });
    const text = await mcpText(
      "agn_recommend",
      { prompt: "fix the auth test", repo: "r7k" },
      client,
    );
    expect(text).toBe(cli.out.join("\n"));
  });
});

describe("agn_usage matches agn usage --json", () => {
  it("prints the same bytes for the two-window answer outside a worktree", async () => {
    const response = { scannedAt: "now" } as unknown as UsageResponse;
    const client = { usage: () => Promise.resolve(response) };
    const cli = cliOf(client);
    cli.ctx.json = true;
    await usageCommand(cli.ctx).parseAsync([], { from: "user" });
    const text = await mcpText("agn_usage", {}, client);
    expect(text).toBe(cli.out.join("\n"));
  });

  it("prints the same bytes for one task's usage", async () => {
    const response = { task: TASK, usage: USAGE, billing: "subscription" as const };
    const client = { taskUsage: () => Promise.resolve(response) };
    const cli = cliOf(client);
    cli.ctx.json = true;
    await usageCommand(cli.ctx).parseAsync([TASK.id], { from: "user" });
    const text = await mcpText("agn_usage", { task: TASK.id }, client);
    expect(text).toBe(cli.out.join("\n"));
  });
});

describe("agn_status and agn_task against writeJson, the function --json calls", () => {
  it("formats the merged repos-and-tasks answer the way --json would", async () => {
    const client = {
      listRepos: () => Promise.resolve({ repos: [REPO], cursor: 1 }),
      listAllTasks: () =>
        Promise.resolve({ tasks: [{ ...TASK, worktreePresent: true }], cursor: 1 }),
    };
    const text = await mcpText("agn_status", {}, client);
    expect(text).toBe(jsonText({ repos: [REPO], tasks: [{ ...TASK, worktreePresent: true }] }));
  });

  it("formats the merged task-outcome-usage answer the way --json would", async () => {
    const client = {
      getTask: () => Promise.resolve({ task: TASK }),
      taskOutcome: () => Promise.resolve({ task: TASK, outcome: null }),
      taskUsage: () => Promise.resolve({ task: TASK, usage: USAGE, billing: null }),
    };
    const text = await mcpText("agn_task", { task: TASK.id }, client);
    expect(text).toBe(jsonText({ task: TASK, outcome: null, usage: USAGE, billing: null }));
  });
});
