import type { Profile, Task } from "@agnostic/core";
import { RegistryError } from "@agnostic/registry";
import { afterEach, describe, expect, it } from "vitest";
import { addConnection } from "./connections.js";
import { freshLaunchCommand, resumeLaunchCommand } from "./launch-command.js";
import { fixtureCatalog, fixtureDetection } from "./test-detection.js";
import { recommendContext } from "./test-recommend-context.js";

const task: Task = {
  id: "t3n9v2wxyz",
  repoId: "r7k2m4pqrs",
  title: "add a --verbose flag",
  prompt: "add a --verbose flag",
  profileId: "claude-code:default:native",
  worktreePath: "/home/.agnostic/worktrees/r7k2m4pqrs/t3n9v2wxyz",
  branch: "agn/flag",
  status: "stopped",
  origin: "agn",
  baseCommit: null,
  compareId: null,
  bot: null,
  startedBy: null,
  createdAt: "2026-09-11T10:00:00.000Z",
  updatedAt: "2026-09-11T10:00:00.000Z",
  session: {
    harness: "claude-code",
    sessionId: "sess-42",
    tmuxSession: null,
    tmuxSocket: null,
    launchId: null,
    pid: null,
    cwd: "/home/.agnostic/worktrees/r7k2m4pqrs/t3n9v2wxyz",
    lastSeenAt: "2026-09-11T10:00:00.000Z",
  },
};

function profile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: "claude-code:default:native",
    harness: "claude-code",
    model: null,
    route: "native",
    billing: "subscription",
    available: true,
    evidence: "binary",
    tier: 1,
    ...overrides,
  };
}

let cleanup: (() => Promise<void>) | null = null;

afterEach(async () => {
  await cleanup?.();
  cleanup = null;
});

async function fixture(secrets: Record<string, string> = {}) {
  const built = await recommendContext(fixtureDetection(), await fixtureCatalog());
  cleanup = built.close;
  const store = await built.ctx.secretStore();
  for (const [k, v] of Object.entries(secrets)) {
    await store.set(k, v);
  }
  const boundTask: Task = { ...task, repoId: built.repo.id };
  return { ctx: built.ctx, repo: built.repo, task: boundTask };
}

describe("resumeLaunchCommand", () => {
  it("is null when the task never captured a session id, so the caller composes a fresh prompt", async () => {
    const { ctx, repo, task: t } = await fixture();
    const noSession = { ...t, session: { ...t.session, sessionId: null } } as Task;
    expect(await resumeLaunchCommand(ctx, repo, noSession, profile())).toBeNull();
  });

  it("hands the session id back to a harness that supports native resume", async () => {
    const { ctx, repo, task: t } = await fixture({ ANTHROPIC_API_KEY: "stored-secret" });
    const command = await resumeLaunchCommand(ctx, repo, t, profile());
    expect(command).toEqual({
      command: "claude",
      args: ["--resume", "sess-42"],
      env: { PATH: "/opt/bin", AGN_TASK_ID: t.id },
      secretEnv: { ANTHROPIC_API_KEY: "stored-secret" },
      promptAfterStart: null,
    });
  });

  it("falls back to fresh when the harness has no resume route at all", async () => {
    const { ctx, repo, task: t } = await fixture();
    const session = { ...t.session, harness: "cursor-agent" as const };
    const cursor = { ...t, session } as Task;
    const cursorProfile = profile({ id: "cursor-agent:default:native", harness: "cursor-agent" });
    expect(await resumeLaunchCommand(ctx, repo, cursor, cursorProfile)).toBe(null);
  });

  it("falls back to fresh when the recorded route cannot resume by id (Codex on local)", async () => {
    const { ctx, repo, task: t } = await fixture();
    const codex = { ...t, session: { ...t.session, harness: "codex" as const } } as Task;
    const local = profile({ id: "codex:default:local", harness: "codex", route: "local" });
    expect(await resumeLaunchCommand(ctx, repo, codex, local)).toBeNull();
  });

  it("falls back to fresh when the recorded session id cannot be passed to a harness", async () => {
    const { ctx, repo, task: t } = await fixture();
    const invalid = { ...t, session: { ...t.session, sessionId: "-not-a-real-id" } } as Task;
    expect(await resumeLaunchCommand(ctx, repo, invalid, profile())).toBeNull();
  });

  it("lets a provider-key-missing failure propagate instead of falling back", async () => {
    const { ctx, repo, task: t } = await fixture();
    const gateway = profile({
      id: "claude-code:default:anthropic-gateway",
      route: "anthropic-gateway",
    });
    await expect(resumeLaunchCommand(ctx, repo, t, gateway)).rejects.toThrowError(
      expect.objectContaining({ code: "provider-key-missing" }),
    );
  });

  it("lets any other registry refusal propagate too", async () => {
    const { ctx, repo, task: t } = await fixture();
    const unsupported = profile({ id: "claude-code:default:local", route: "local" });
    await expect(resumeLaunchCommand(ctx, repo, t, unsupported)).rejects.toThrowError(
      expect.objectContaining({ code: "route-unsupported" }),
    );
  });

  it("is a RegistryError in every propagating case", async () => {
    const { ctx, repo, task: t } = await fixture();
    const gateway = profile({
      id: "claude-code:default:anthropic-gateway",
      route: "anthropic-gateway",
    });
    await expect(resumeLaunchCommand(ctx, repo, t, gateway)).rejects.toBeInstanceOf(RegistryError);
  });

  it("delivers allowed connections and their secrets on freshLaunchCommand without leaking values", async () => {
    const {
      ctx,
      repo,
      task: t,
    } = await fixture({
      LINEAR_API_KEY: "lin-secret-val",
      OTHER_SECRET: "should-not-leak",
    });
    await addConnection(ctx, {
      name: "linear",
      url: "https://mcp.linear.app/mcp",
      headers: { Authorization: "$LINEAR_API_KEY" },
      repos: [repo.id],
    });
    await addConnection(ctx, {
      name: "other",
      url: "https://other.example/mcp",
      headers: { Authorization: "$OTHER_SECRET" },
      repos: [],
    });

    const claudeCmd = await freshLaunchCommand(ctx, repo, t, profile());
    const flagIndex = claudeCmd.args.indexOf("--mcp-config");
    expect(flagIndex).toBeGreaterThanOrEqual(0);
    expect(claudeCmd.args[flagIndex + 1]).toContain(`agn-${t.id}.mcp.json`);
    expect(claudeCmd.secretEnv).toEqual({ LINEAR_API_KEY: "lin-secret-val" });
    expect(claudeCmd.env.LINEAR_API_KEY).toBeUndefined();
    expect(claudeCmd.args.join(" ")).not.toContain("lin-secret-val");

    const codexProfile = profile({ id: "codex:default:native", harness: "codex" });
    const codexCmd = await freshLaunchCommand(ctx, repo, t, codexProfile);
    expect(codexCmd.args.some((a) => a.includes("mcp_servers.linear.url"))).toBe(true);
    expect(codexCmd.args.join(" ")).not.toContain("lin-secret-val");
    expect(codexCmd.secretEnv).toEqual({ LINEAR_API_KEY: "lin-secret-val" });
  });
});
