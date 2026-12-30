import type { ApiKeyReport } from "@agnostic/core";
import { apiKeyVars } from "@agnostic/registry";
import type { SecretStore } from "./secret-store.js";

/**
 * Base environment with every registry provider key laid over it from the secret store (store wins
 * over the shell environment, so a login-service daemon and a terminal daemon see the same key).
 */
export async function providerEnv(
  env: Record<string, string>,
  store: SecretStore,
): Promise<Record<string, string>> {
  const merged = { ...env };
  for (const variable of apiKeyVars()) {
    const stored = await store.get(variable.name);
    if (stored !== null) {
      merged[variable.name] = stored;
    }
  }
  return merged;
}

/** Presence and source for `POST /doctor`: never carries a value. */
export async function apiKeyReports(
  env: Record<string, string>,
  store: SecretStore,
): Promise<ApiKeyReport[]> {
  return await Promise.all(
    apiKeyVars().map(async (variable) => {
      const stored = await store.get(variable.name);
      const source = stored !== null ? "secret" : env[variable.name] ? "environment" : null;
      return { name: variable.name, set: source !== null, source, usedBy: variable.usedBy };
    }),
  );
}
