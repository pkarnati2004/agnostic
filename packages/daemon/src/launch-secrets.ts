import { apiKeyVars } from "@agnostic/registry";
import type { DaemonContext } from "./app.js";

export type SplitLaunchEnv = {
  env: Record<string, string>;
  secretEnv: Record<string, string>;
  missing: string[];
};

const SENSITIVE_SPEC_KEY = /(_API_KEY|_AUTH_TOKEN)$/;

/**
 * Separates non-secret environment variables from secrets (provider keys, gateway auth tokens, and
 * `$NAME` variables referenced by the run's allowed MCP servers). Values in `secretEnv` travel via
 * tmux `update-environment` + client env rather than `-e` argv flags.
 */
export async function splitLaunchEnv(
  ctx: DaemonContext,
  baseEnv: Record<string, string>,
  specEnv: Record<string, string>,
  referencedNames: string[],
): Promise<SplitLaunchEnv> {
  const store = await ctx.secretStore();
  const providerKeys = new Set(apiKeyVars().map((variable) => variable.name));
  const secretKeys = new Set<string>([...providerKeys, ...referencedNames]);
  for (const key of Object.keys(specEnv)) {
    if (SENSITIVE_SPEC_KEY.test(key)) {
      secretKeys.add(key);
    }
  }

  const merged = { ...baseEnv, ...specEnv };
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(merged)) {
    if (!secretKeys.has(key)) {
      env[key] = value;
    }
  }

  const secretEnv: Record<string, string> = {};
  const missing: string[] = [];
  for (const name of secretKeys) {
    // A route-computed token (e.g. gateway ANTHROPIC_AUTH_TOKEN) stays as specEnv set it;
    // otherwise the secret store wins over the daemon's own environment.
    const value = specEnv[name] ?? (await store.get(name)) ?? baseEnv[name] ?? null;
    if (value !== null) {
      secretEnv[name] = value;
    } else if (referencedNames.includes(name)) {
      missing.push(name);
      ctx.log.info("secret not set for launch", { name });
    }
  }
  return { env, secretEnv, missing };
}
