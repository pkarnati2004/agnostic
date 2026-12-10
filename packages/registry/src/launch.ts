import type { HarnessId, PermissionMode, Profile } from "@agnostic/core";
import type { LocalServer } from "./detect-local-servers.js";
import { RegistryError } from "./error.js";
import { gatewayFor } from "./gateways.js";
import type { HarnessDefinition, HeadlessRun } from "./harness-definition.js";
import { harnessDefinition, harnesses } from "./harness-list.js";

export type LaunchSpec = {
  command: string;
  args: string[];
  /** Only what the route adds; the executor merges it over the environment it already has. */
  env: Record<string, string>;
};

export type LaunchOptions = {
  prompt?: string;
  env: Record<string, string>;
  servers?: LocalServer[];
  /** The worktree agn made for this task, when it has one; null for a task running in the checkout. */
  worktreePath?: string | null;
};

/** The local provider agn writes into Codex's `-c` overrides; the name is ours, not the server's. */
const LOCAL_PROVIDER = "agn-local";

const SESSION_ID_MAX_LENGTH = 512;

export function launchSpec(
  profile: Profile,
  opts: LaunchOptions,
): LaunchSpec & { promptAfterStart: string | null } {
  const def = supportedDefinition(profile);
  const args = [
    ...def.launch,
    ...trustArgs(def, opts.worktreePath ?? null),
    ...routeArgs(def, profile, opts.servers ?? []),
  ];
  const prompt = opts.prompt && opts.prompt.length > 0 ? opts.prompt : null;
  let promptAfterStart: string | null = null;
  if (prompt !== null) {
    if (def.prompt.kind === "argv") {
      args.push(...(def.prompt.separator ? [def.prompt.separator] : []), prompt);
    } else if (def.prompt.kind === "flag") {
      args.push(def.prompt.flag, prompt);
    } else {
      promptAfterStart = prompt;
    }
  }
  return { command: def.binary, args, env: routeEnv(def, profile, opts.env), promptAfterStart };
}

/** A one-shot read-only run: the prompt goes in on stdin, the whole answer comes back on stdout. */
export type HeadlessSpec = LaunchSpec & { input: string };

/**
 * The same profile as a launch, asked to answer once and exit. Nothing of the interactive start
 * survives: no launch tokens, no prompt on argv, no session for anyone to attach to.
 */
export function headlessSpec(
  profile: Profile,
  opts: { prompt: string; env: Record<string, string> },
): HeadlessSpec {
  const def = supportedDefinition(profile);
  // A local route builds its provider overrides from a server list a headless call does not have.
  if (def.headless === null || profile.route === "local") {
    throw new RegistryError(`${def.name} has no headless form agn can run`, {
      code: "headless-unsupported",
      hint: "Name another profile in spec_writer in ~/.agnostic/config.yaml.",
    });
  }
  return {
    command: def.binary,
    args: [...def.headless, ...routeArgs(def, profile, [])],
    env: routeEnv(def, profile, opts.env),
    input: opts.prompt,
  };
}

/** A one-shot run that may act: the prompt on stdin, its stdout read back by `parse`. */
export type HeadlessRunSpec = HeadlessSpec & { parse: HeadlessRun["parse"] };

/**
 * The profile as an unattended bot run: the row's one-shot argv, its flags for the permission mode
 * asked for and nothing more, then the same route arguments and env a launch gets.
 */
export function headlessRunSpec(
  profile: Profile,
  opts: {
    prompt: string;
    env: Record<string, string>;
    permissionMode: PermissionMode;
    worktreePath?: string | null;
  },
): HeadlessRunSpec {
  // `assertUnattended` has already checked the route.
  const form = assertUnattended(profile);
  const def = harnessDefinition(profile.harness);
  return {
    command: def.binary,
    args: [
      // Before the subcommand, as for a resume: a trust argument belongs to the binary.
      ...trustArgs(def, opts.worktreePath ?? null),
      ...form.args,
      ...form.permission[opts.permissionMode],
      ...routeArgs(def, profile, []),
    ],
    env: routeEnv(def, profile, opts.env),
    input: opts.prompt,
    parse: form.parse,
  };
}

/** The profile's one-shot form; throws headless-run-unsupported when it has none agn can run. */
export function assertUnattended(profile: Profile): HeadlessRun {
  const def = supportedDefinition(profile);
  const form = def.headlessRun;
  // A local route builds its provider overrides from a server list a one-shot run does not have.
  if (form === null || profile.route === "local") {
    const targets = headlessRunTargets().join(", ");
    throw new RegistryError(`${def.name} has no unattended form agn can run`, {
      code: "headless-run-unsupported",
      hint: `Set profile in the bot file to one of ${targets} on a non-local route; agn doctor lists which are installed.`,
    });
  }
  return form;
}

/** The harnesses a bot can run unattended on, in registry order. */
export function headlessRunTargets(): HarnessId[] {
  return harnesses.filter((def) => def.headlessRun !== null).map((def) => def.id);
}

export function resumeSpec(
  profile: Profile,
  sessionId: string,
  env: Record<string, string>,
  /** A resume relaunches the harness, so a worktree needs the same trust override a fresh start gets. */
  worktreePath: string | null = null,
): LaunchSpec {
  const def = supportedDefinition(profile);
  if (!def.resume) {
    throw new RegistryError(`${def.name} cannot resume a session by id`, {
      code: "resume-unsupported",
      hint: `Start ${def.name} again with the task context instead.`,
    });
  }
  // Resuming on the local route would need the server list to rebuild the provider overrides,
  // and without them the harness would quietly run against its own default provider.
  if (profile.route === "local") {
    throw new RegistryError(`${def.name} cannot resume a session on a local server`, {
      code: "resume-unsupported",
      hint: `Start ${def.name} again with the task context instead.`,
    });
  }
  return {
    command: def.binary,
    // Before the resume argv: a trust argument belongs to the binary, not to its subcommand.
    args: [...trustArgs(def, worktreePath), ...def.resume.args(sessionIdOrThrow(sessionId))],
    env: routeEnv(def, profile, env),
  };
}

/**
 * What this harness needs to run in a worktree agn made: a linked worktree is outside the trust the
 * user granted the repo, and a harness that asks about it stops the launch dead (ADR 035, amended
 * 2026-09-28). The row's builder answers for this launch only; nothing is written to the user's
 * config, and no approval or sandbox setting is relaxed.
 */
function trustArgs(def: HarnessDefinition, worktreePath: string | null): string[] {
  return worktreePath === null ? [] : (def.worktreeTrust?.args(worktreePath) ?? []);
}

function supportedDefinition(profile: Profile): HarnessDefinition {
  const def = harnessDefinition(profile.harness);
  if (!def.routes.includes(profile.route)) {
    throw new RegistryError(`${def.name} cannot be launched on the ${profile.route} route`, {
      code: "route-unsupported",
      hint: `${def.name} supports: ${def.routes.join(", ")}.`,
    });
  }
  return def;
}

/** Args the route adds to a fresh launch: the model flag, or Codex's local provider overrides. */
function routeArgs(def: HarnessDefinition, profile: Profile, servers: LocalServer[]): string[] {
  if (profile.route === "local") {
    return localProviderArgs(profile, servers);
  }
  if (!profile.model || !def.modelFlag) {
    return [];
  }
  // OpenRouter ids are namespaced by the provider the harness routes through.
  const model = profile.route === "openrouter" ? `openrouter/${profile.model}` : profile.model;
  return [def.modelFlag, model];
}

/** Env the route adds. A resumed session runs on the same route, so it needs this too. */
function routeEnv(
  def: HarnessDefinition,
  profile: Profile,
  env: Record<string, string>,
): Record<string, string> {
  const gateway = gatewayFor(profile.route);
  if (!gateway) {
    return {};
  }
  const key = env[gateway.envKey];
  if (!key) {
    throw new RegistryError(
      `${def.name} needs ${gateway.envKey} to use the ${profile.route} route`,
      {
        code: "provider-key-missing",
        hint: `Export ${gateway.envKey} and run agn doctor again.`,
      },
    );
  }
  if (profile.route === "anthropic-gateway") {
    return {
      ...(gateway.baseUrl ? { ANTHROPIC_BASE_URL: gateway.baseUrl } : {}),
      ANTHROPIC_AUTH_TOKEN: key,
    };
  }
  return { [gateway.envKey]: key };
}

function localProviderArgs(profile: Profile, servers: LocalServer[]): string[] {
  const model = profile.model;
  const server = model === null ? undefined : servers.find((s) => s.models.includes(model));
  if (!model || !server) {
    throw new RegistryError(`no local server is serving ${model ?? "a model"}`, {
      code: "server-not-found",
      hint: "Start LM Studio or Ollama, load the model, then run agn doctor again.",
    });
  }
  return [
    "-c",
    `model_provider=${LOCAL_PROVIDER}`,
    "-c",
    `model_providers.${LOCAL_PROVIDER}.name=${LOCAL_PROVIDER}`,
    "-c",
    `model_providers.${LOCAL_PROVIDER}.base_url=${server.baseUrl}/v1`,
    "-c",
    `model=${model}`,
  ];
}

function sessionIdOrThrow(sessionId: string): string {
  const trimmed = sessionId.trim();
  // A leading dash would read as a flag, and control characters would reach the terminal raw.
  const usable =
    trimmed.length > 0 &&
    trimmed.length <= SESSION_ID_MAX_LENGTH &&
    !trimmed.startsWith("-") &&
    ![...trimmed].some((char) => {
      const code = char.charCodeAt(0);
      return code <= 0x1f || code === 0x7f;
    });
  if (!usable) {
    throw new RegistryError("that session id cannot be passed to a harness", {
      code: "session-id-invalid",
      hint: "Use the session id agn recorded for the task.",
    });
  }
  return trimmed;
}
