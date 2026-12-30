import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type HooksInstallResponse,
  type HooksUninstallResponse,
  newId,
  type Repo,
} from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDaemon, type TestDaemon } from "../test-daemon.js";
import { fixtureDetection } from "../test-detection.js";

let daemon: TestDaemon;
let repo: Repo;

beforeEach(async () => {
  // Both tier-1 harnesses installed, so "every harness that has a hook" is more than one row.
  daemon = await createTestDaemon({
    detect: () => Promise.resolve(fixtureDetection(["sonnet-4.5"], ["claude-code", "codex"])),
  });
  repo = await daemon.addRepo();
  vi.spyOn(process.stderr, "write").mockReturnValue(true);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await daemon.close();
});

function install(body: Record<string, string> = {}): Promise<Response> {
  return daemon.request(`/repos/${repo.id}/hooks`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function uninstall(body: Record<string, string> = {}): Promise<Response> {
  return daemon.request(`/repos/${repo.id}/hooks`, {
    method: "DELETE",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const userSettings = () => join(daemon.home, ".claude", "settings.json");

async function readUserCommand(): Promise<string | undefined> {
  const text = await readFile(userSettings(), "utf8");
  return (JSON.parse(text) as { statusLine?: { command?: string } }).statusLine?.command;
}

describe("POST /repos/:id/hooks", () => {
  it("installs for one named harness, into the repo", async () => {
    const response = await install({ harness: "claude-code" });
    expect(response.status).toBe(200);
    const { installs } = (await response.json()) as HooksInstallResponse;
    expect(installs).toEqual([
      {
        harness: "claude-code",
        file: join(repo.path, ".claude", "settings.local.json"),
        changed: true,
        verify: null,
      },
    ]);
    const settings = await readFile(installs[0]?.file ?? "", "utf8");
    expect(settings).toContain(join(daemon.paths.hooks, "post.sh"));
    expect(settings).not.toContain("Bearer");
  });

  it("writes the hook script agn's config points at", async () => {
    await install({ harness: "claude-code" });
    expect(await readFile(join(daemon.paths.hooks, "post.sh"), "utf8")).toContain("curl");
  });

  it("installs for every harness that has a hook when none is named", async () => {
    const { installs } = (await (await install()).json()) as HooksInstallResponse;
    expect(installs.map((result) => result.harness).sort()).toEqual(["claude-code", "codex"]);
  });

  it("writes Kimi's hooks into the config under the home the daemon was given", async () => {
    const { installs } = (await (
      await install({ harness: "kimi" })
    ).json()) as HooksInstallResponse;
    expect(installs).toHaveLength(1);
    expect(installs[0]?.file).toBe(join(daemon.home, ".kimi-code", "config.toml"));
    const config = await readFile(installs[0]?.file ?? "", "utf8");
    expect(config).toContain("[[hooks]]");
    expect(config).toContain(join(daemon.paths.hooks, "post.sh"));
    expect(config).not.toContain("Bearer");
  });

  it("refuses a harness that has no installer", async () => {
    const response = await install({ harness: "other:mytool" });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: "hook-unsupported" } });
  });

  it("refuses a body that is not a request", async () => {
    const response = await install({ harnes: "codex" });
    expect(response.status).toBe(400);
  });

  it("installs Claude Code's status line for the user, and says what it captures", async () => {
    const { statusLine } = (await (
      await install({ harness: "claude-code" })
    ).json()) as HooksInstallResponse;
    expect(statusLine).toEqual({
      file: userSettings(),
      changed: true,
      capture: "all-sessions",
    });
    expect(await readUserCommand()).toContain(join(daemon.paths.hooks, "statusline.sh"));
  });

  it("answers with no status line for a harness that has no such slot", async () => {
    const response = (await (await install({ harness: "gemini" })).json()) as HooksInstallResponse;
    expect(response.statusLine).toBeNull();
  });

  it("leaves the user's settings file alone when the config opts out", async () => {
    await writeFile(daemon.paths.config, "hooks:\n  claude_statusline: repo\n");
    const { statusLine } = (await (
      await install({ harness: "claude-code" })
    ).json()) as HooksInstallResponse;
    expect(statusLine).toMatchObject({ changed: false, capture: "agn-tasks" });
    await expect(readFile(userSettings(), "utf8")).rejects.toThrow();
  });

  it("installs into the checkout and a live task's worktree, one result per file", async () => {
    const worktree = await mkdtemp(join(tmpdir(), "agn-worktree-"));
    try {
      const now = new Date().toISOString();
      const id = newId();
      daemon.ledger.tasks.insert({
        id,
        repoId: repo.id,
        title: "a task",
        prompt: "do the thing",
        profileId: "claude-code:default:native",
        worktreePath: worktree,
        branch: null,
        status: "queued",
        origin: "agn",
        baseCommit: null,
        compareId: null,
        bot: null,
        startedBy: null,
        createdAt: now,
        updatedAt: now,
      });
      daemon.ledger.tasks.start(id, {
        branch: null,
        baseCommit: null,
        session: {
          harness: "claude-code",
          sessionId: null,
          tmuxSession: `agn-${id}`,
          tmuxSocket: "agn-test",
          launchId: newId(),
          pid: null,
          cwd: worktree,
          lastSeenAt: now,
        },
      });

      const { installs } = (await (
        await install({ harness: "claude-code" })
      ).json()) as HooksInstallResponse;
      expect(installs.map((result) => result.file).sort()).toEqual(
        [
          join(repo.path, ".claude", "settings.local.json"),
          join(worktree, ".claude", "settings.local.json"),
        ].sort(),
      );

      // Codex's file is per user, so the same two directories collapse to the one install.
      const codex = (await (await install({ harness: "codex" })).json()) as HooksInstallResponse;
      expect(codex.installs).toHaveLength(1);
    } finally {
      await rm(worktree, { recursive: true, force: true });
    }
  });
});

describe("DELETE /repos/:id/hooks", () => {
  it("removes agn's entries and the status line it installed for the user", async () => {
    await install({ harness: "claude-code" });

    const response = await uninstall({ harness: "claude-code" });

    expect(response.status).toBe(200);
    const { uninstalls, statusLine } = (await response.json()) as HooksUninstallResponse;
    expect(uninstalls).toEqual([
      {
        harness: "claude-code",
        file: join(repo.path, ".claude", "settings.local.json"),
        changed: true,
        verify: null,
      },
    ]);
    expect(statusLine).toEqual({ file: userSettings(), changed: true, capture: "none" });
    expect(await readUserCommand()).toBeUndefined();
    expect(await readFile(uninstalls[0]?.file ?? "", "utf8")).not.toContain("post.sh");
  });

  it("takes its exclude line out and leaves the user's lines", async () => {
    const exclude = join(repo.path, ".git", "info", "exclude");
    await mkdir(join(repo.path, ".git", "info"), { recursive: true });
    await writeFile(exclude, "build/\n", "utf8");
    await install({ harness: "claude-code" });
    expect(await readFile(exclude, "utf8")).toBe("build/\n.claude/settings.local.json\n");

    await uninstall({ harness: "claude-code" });

    expect(await readFile(exclude, "utf8")).toBe("build/\n");
  });

  it("logs an exclude file it cannot rewrite and still uninstalls", async () => {
    await install({ harness: "claude-code" });
    const info = join(repo.path, ".git", "info");
    await chmod(info, 0o555);
    try {
      const response = await uninstall({ harness: "claude-code" });
      expect(response.status).toBe(200);
      expect(await daemon.readLog()).toContain("hooks exclude removal failed harness=claude-code");
    } finally {
      await chmod(info, 0o755);
    }
  });

  it("puts a status line of the user's own back as they wrote it", async () => {
    await mkdir(join(daemon.home, ".claude"), { recursive: true });
    await writeFile(
      userSettings(),
      JSON.stringify({ statusLine: { type: "command", command: "mine", padding: 0 } }),
      "utf8",
    );
    await install({ harness: "claude-code" });
    expect(await readUserCommand()).toContain("'mine'");

    await uninstall({ harness: "claude-code" });

    const text = await readFile(userSettings(), "utf8");
    expect(JSON.parse(text)).toEqual({
      statusLine: { type: "command", command: "mine", padding: 0 },
    });
  });

  it("answers with no status line for a harness that has no such slot", async () => {
    const response = (await (
      await uninstall({ harness: "gemini" })
    ).json()) as HooksUninstallResponse;
    expect(response.statusLine).toBeNull();
    expect(response.uninstalls).toHaveLength(1);
  });

  it("refuses a harness that has no installer", async () => {
    const response = await uninstall({ harness: "other:mytool" });
    expect(response.status).toBe(404);
  });
});
