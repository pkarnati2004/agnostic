import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { type PermissionMode, parseProfileId, type Task } from "@agnostic/core";
import { harnessDefinition } from "@agnostic/registry";
import { afterEach, describe, expect, it } from "vitest";
import type { DaemonContext } from "./app.js";
import { freshLaunchCommand } from "./launch-command.js";
import { fakeSecretStore } from "./secret-store-fake.js";
import { type BotFixture, createBotDaemon } from "./test-bot.js";

// A one-shot run is a launch with the interactive start swapped for the row's one-shot form, so
// whatever the route adds must be the same bytes. The Codex run's output is the Claude fixture's,
// which Codex's parser refuses: the argv and env are what these tests read, not the end.
const KEY = { MOONSHOT_API_KEY: "moonshot-test-key" };
const MODES: PermissionMode[] = ["default", "edits", "full"];

let fx: BotFixture;

afterEach(() => fx.close());

/** What `freshLaunchCommand` reads of a context, over the test daemon's own ledger and paths. */
function twin(env: Record<string, string>): DaemonContext {
  const store = fakeSecretStore();
  return {
    paths: fx.daemon.paths,
    ledger: fx.daemon.ledger,
    env,
    secretStore: () => Promise.resolve(store),
    detection: { current: () => Promise.resolve({ servers: [] }) },
    log: { warn: () => undefined, info: () => undefined },
  } as unknown as DaemonContext;
}

function envOf(text: string): Map<string, string> {
  const pairs = text
    .split("\n")
    .filter((line) => line.includes("="))
    .map((line): [string, string] => [
      line.slice(0, line.indexOf("=")),
      line.slice(line.indexOf("=") + 1),
    ]);
  return new Map(pairs);
}

async function ranWith(profile: string, ceiling: PermissionMode, asked: PermissionMode) {
  fx = await createBotDaemon({ env: KEY });
  await fx.writeBot("daily", `---\nprofile: ${profile}\npermissionMode: ${ceiling}\n---\nTidy.\n`);
  const repo = await fx.daemon.addRepo();
  const started = await fx.started("daily", { repo: repo.id, permissionMode: asked });
  await fx.settled(started.id);
  const task = fx.daemon.ledger.tasks.get(started.id) as Task;
  const repoRow = fx.daemon.ledger.repos.get(repo.id);
  if (repoRow === null || repoRow === undefined) {
    throw new Error("the repo row is gone");
  }
  const fresh = await freshLaunchCommand(twin(KEY), repoRow, task, {
    id: profile,
    ...parseProfileId(profile),
    billing: "subscription",
    available: true,
    evidence: "binary",
    tier: 1,
  });
  const argv = (await fx.seen(task.id, "argv.txt")).split("\n").slice(0, -1);
  const env = envOf(await fx.seen(task.id, "env.txt"));
  return { task, fresh, argv, env };
}

describe.each([
  ["claude-code:fable:anthropic-gateway", "claude-code"],
  ["claude-code:fable:native", "claude-code"],
  ["codex:gpt-6-mini:native", "codex"],
] as const)("a repo run on %s", (profile, harness) => {
  it.each(MODES)(
    "builds the launch's route args and env, plus the row's flags, in %s mode",
    async (mode) => {
      const { task, fresh, argv, env } = await ranWith(profile, mode, mode);
      const form = harnessDefinition(harness).headlessRun;
      if (form === null) {
        throw new Error(`${harness} has no one-shot form`);
      }
      // A launch ends with the prompt as one argument; everything before it is the trust argument
      // and the route's, which a one-shot run keeps and puts the row's own argv between.
      expect(fresh.args.at(-1)).toMatch(/^# Task /);
      const before = fresh.args.slice(0, -1);
      const trust = harnessDefinition(harness).worktreeTrust?.args(task.worktreePath ?? "") ?? [];
      expect(before.slice(0, trust.length)).toEqual(trust);
      expect(argv).toEqual([
        ...trust,
        ...form.args,
        ...form.permission[mode],
        ...before.slice(trust.length),
      ]);

      // Every variable the launch sets (env + secretEnv) is set the same way, and the run adds none.
      const combined = { ...fresh.env, ...fresh.secretEnv };
      for (const [name, value] of Object.entries(combined)) {
        expect(env.get(name), name).toBe(value);
      }
      const extra = [...env.keys()].filter(
        (name) => !(name in combined) && !(name in process.env) && !SHELL_ADDED.has(name),
      );
      expect(extra.filter((name) => !DAEMON_ENV.has(name))).toEqual([]);
    },
  );
});

describe("the approval setting of a run", () => {
  it("relaxes nothing beyond the mode asked for, whatever the ceiling", async () => {
    const { argv } = await ranWith("claude-code:fable:native", "full", "default");
    expect(argv.join(" ")).not.toMatch(/dangerously|acceptEdits/);
    const run = await ranWith("claude-code:fable:native", "full", "edits");
    expect(run.argv).toContain("acceptEdits");
    expect(run.argv.join(" ")).not.toContain("dangerously");
  });

  it("reads the same route env for a home run, whose cwd is its run directory", async () => {
    fx = await createBotDaemon({ env: KEY });
    await fx.writeBot("daily", "---\nprofile: claude-code:fable:anthropic-gateway\n---\nTidy.\n");
    const task = await fx.started("daily");
    await fx.settled(task.id, "done");
    const env = envOf(await fx.seen(task.id, "env.txt"));
    expect(env.get("ANTHROPIC_AUTH_TOKEN")).toBe(KEY.MOONSHOT_API_KEY);
    expect(env.get("AGN_TASK_ID")).toBe(task.id);
    const runJson = await readFile(join(fx.daemon.paths.runs, task.id, "run.json"), "utf8");
    expect(runJson).not.toContain(KEY.MOONSHOT_API_KEY);
  });
});

// What the shell the fake harness runs in adds to any environment it is given.
const SHELL_ADDED = new Set(["PWD", "OLDPWD", "SHLVL", "_"]);
// What the test daemon's own environment holds and this process may not: its tmux socket directory
// and the variable that tells the fake harness where to log.
const DAEMON_ENV = new Set(["BOT_LOG", "TMUX_TMPDIR"]);
