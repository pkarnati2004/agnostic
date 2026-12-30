import {
  type BotDefinition,
  demoteSectionHeadings,
  type PermissionMode,
  type Profile,
  permissionWithin,
  type Recommendation,
  type Repo,
  type RunBotRequest,
  type RunBotResponse,
  readConnections,
  readRepoConfig,
  sessionHandle,
  unknownConnections,
} from "@agnostic/core";
import { assertUnattended, headlessRunTargets } from "@agnostic/registry";
import type { DaemonContext } from "./app.js";
import { assertBotBelowMax } from "./bot-guard.js";
import { runUnattended } from "./bot-run.js";
import { readBot } from "./bots.js";
import { assertWithinBudget } from "./budget-guard.js";
import { DaemonError } from "./error.js";
import { assertNotHome, ensureHomeRepo } from "./home-repo.js";
import { initialTaskNote } from "./initial-task-note.js";
import { insertQueued } from "./queued-row.js";
import { assertRepoUsable } from "./repo-guard.js";
import { resolveRepoId } from "./resolve-id.js";
import { resolveProfile } from "./resolve-profile.js";
import { cheapestSubscription } from "./spec-writer.js";
import { launchQueued, recommendFor, withCurrentKind } from "./start-task.js";
import { titleFromPrompt } from "./task-title.js";

/** A run with no prompt of its own follows the instructions and nothing else. */
const NO_PROMPT = "Run as instructed.";

/**
 * One run of a bot, as an ordinary task row (pick 1). Every refusal comes before the row exists,
 * cheapest first: the file, its connections, the repo, the bot's own limits, then the profile and
 * the budget, which may read detection and the transcripts. `exclusive` is a schedule fire's rule:
 * the insert refuses while the bot has any run open.
 */
export async function startBotRun(
  ctx: DaemonContext,
  name: string,
  req: RunBotRequest,
  opts: { exclusive: boolean; startedBy?: string },
): Promise<RunBotResponse> {
  assertModeUnattended(req);
  const bot = await readBot(ctx, name);
  await assertConnectionsKnown(ctx, bot);
  const chosen = req.repo === undefined ? null : assertBotMayRun(ctx, bot, req.repo);
  // Early for its hint; the insert checks again, since a second run can pass during the awaits.
  await assertBotBelowMax(ctx, bot);
  const mode = permissionFor(bot, req);
  assertFlagsAllowed(bot, req);
  const repo = chosen === null ? await ensureHomeRepo(ctx) : await usableRepo(ctx, chosen);
  const { profile, recommendation } = await profileFor(ctx, repo, bot, req);
  if (req.attach !== true) {
    assertUnattended(profile);
  }
  await assertWithinBudget(ctx, profile, req.ignoreBudget === true);
  const prompt = req.prompt ?? NO_PROMPT;
  const task = insertQueued(
    ctx,
    repo,
    {
      prompt,
      title: req.prompt === undefined ? bot.name : `${bot.name}: ${titleFromPrompt(prompt)}`,
    },
    {
      profileId: profile.id,
      recommendation,
      compareId: null,
      origin: "bot",
      bot,
      startedBy: opts.startedBy ?? null,
      exclusive: opts.exclusive,
    },
  );
  const launch = {
    profile,
    config: await readRepoConfig(repo.path),
    base: null,
    // The note is the run's spec, without the instructions: those are read from the bot's file.
    note: initialTaskNote(task, demoteSectionHeadings(prompt)),
    skipTests: req.skipTests === true,
  };
  if (req.attach === true) {
    const started = await launchQueued(ctx, repo, task, launch);
    const handle = sessionHandle(started);
    return { task: started, attach: handle === null ? null : ctx.executor.attach(handle) };
  }
  return { task: await runUnattended(ctx, repo, task, { launch, bot, mode }), attach: null };
}

/** An attached run is the interactive launch, which takes no permission flags from agn. */
function assertModeUnattended(req: RunBotRequest): void {
  if (req.attach === true && req.permissionMode !== undefined) {
    throw new DaemonError("--permission applies to unattended runs only, not with --attach", {
      code: "request-invalid",
      hint: "Leave out --permission to attach, or leave out --attach to run with that mode.",
    });
  }
}

/** Delivery waits on the secret store; the names are checked now so a typo fails at once. */
async function assertConnectionsKnown(ctx: DaemonContext, bot: BotDefinition): Promise<void> {
  const unknown = unknownConnections(bot, await readConnections(ctx.paths.mcp));
  if (unknown.length === 0) {
    return;
  }
  throw new DaemonError(
    `${bot.file} names connections ${ctx.paths.mcp} does not have: ${unknown.join(", ")}`,
    {
      code: "bot-connection-unknown",
      hint: "Run `agn connect list` to see the names, then fix connections in the bot file.",
    },
  );
}

/** The repo `ref` names, when the bot may run there: not the home row, and within its `repos`. */
export function assertBotMayRun(ctx: DaemonContext, bot: BotDefinition, ref: string): Repo {
  const repo = resolveRepoId(ctx.ledger, ref);
  assertNotHome(repo, "be named with --repo", "Leave out --repo to run in the home repo.");
  const { repos } = bot.limits;
  if (repos === "all" || repos.includes(repo.id)) {
    return repo;
  }
  throw new DaemonError(`bot ${bot.name} may not run in ${repo.name}`, {
    code: "bot-repo-denied",
    hint: `Add ${repo.id} to repos in ${bot.file}, or run it in one of: ${repos.join(", ") || "none"}.`,
  });
}

/** The bot's mode is the ceiling: a run may ask for less, never for more. */
function permissionFor(bot: BotDefinition, req: RunBotRequest): PermissionMode {
  const ceiling = bot.limits.permissionMode;
  const asked = req.permissionMode ?? ceiling;
  if (permissionWithin(asked, ceiling)) {
    return asked;
  }
  throw new DaemonError(`bot ${bot.name} runs with at most ${ceiling} permissions, not ${asked}`, {
    code: "bot-permission-denied",
    hint: `Raise permissionMode in ${bot.file} to allow it.`,
  });
}

function assertFlagsAllowed(bot: BotDefinition, req: RunBotRequest): void {
  if (req.ignoreBudget === true && !bot.limits.allowIgnoreBudget) {
    throw flagDenied(bot, "ignoreBudget", "allowIgnoreBudget");
  }
  if (req.skipTests === true && !bot.limits.allowSkipTests) {
    throw flagDenied(bot, "skipTests", "allowSkipTests");
  }
}

function flagDenied(bot: BotDefinition, flag: string, key: string): DaemonError {
  return new DaemonError(`bot ${bot.name} may not run with ${flag}`, {
    code: "bot-flag-denied",
    hint: `Set ${key}: true in ${bot.file} to allow it.`,
  });
}

/** As `agn run` treats a repo: usable on disk, its kind read again, its dead folder task released. */
async function usableRepo(ctx: DaemonContext, registered: Repo): Promise<Repo> {
  await assertRepoUsable(registered);
  const repo = await withCurrentKind(ctx, registered);
  if (repo.kind === "folder") {
    await ctx.lifecycle.reconcileAll();
  }
  return repo;
}

/**
 * Pick 14: `recommended` in a repo is what `agn run` with no --profile picks; in the home repo it
 * is the cheapest subscription profile that can run unattended (ADR 028's rule).
 */
async function profileFor(
  ctx: DaemonContext,
  repo: Repo,
  bot: BotDefinition,
  req: RunBotRequest,
): Promise<{ profile: Profile; recommendation: Recommendation | null }> {
  if (bot.profile !== "recommended") {
    return {
      profile: await resolveProfile(ctx, repo, { profile: bot.profile }),
      recommendation: null,
    };
  }
  if (repo.kind !== "home") {
    const recommendation = await recommendFor(ctx, repo, { prompt: req.prompt ?? NO_PROMPT });
    const fallback = recommendation?.recommended.profileId ?? null;
    return { profile: await resolveProfile(ctx, repo, {}, fallback), recommendation };
  }
  const { profiles } = await ctx.detection.current();
  const targets = headlessRunTargets();
  const pick = cheapestSubscription(profiles, ctx.catalog.current().catalog, (harness) =>
    targets.includes(harness),
  );
  if (pick === null) {
    throw new DaemonError("no subscription-billed agent on this machine can run a bot unattended", {
      code: "headless-run-unsupported",
      hint: noSubscriptionHint(bot, profiles, targets),
    });
  }
  return { profile: pick.profile, recommendation: null };
}

/** Names the detected profiles that could run the bot, since setting one in the file is the consent. */
function noSubscriptionHint(
  bot: BotDefinition,
  profiles: Profile[],
  targets: readonly string[],
): string {
  const ids = profiles
    .filter((profile) => profile.available && targets.includes(profile.harness))
    .map((profile) => profile.id);
  if (ids.length === 0) {
    return `Set profile in ${bot.file} to a profile id; agn doctor lists which agents can run unattended.`;
  }
  return `Set profile in ${bot.file} to one of ${ids.join(", ")}; each can run unattended but bills per token.`;
}
