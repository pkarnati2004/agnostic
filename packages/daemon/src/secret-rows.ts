import {
  readConnections,
  readMcpConfig,
  referencedSecrets,
  type SecretRow,
  type SecretsResponse,
} from "@agnostic/core";
import { apiKeyVars } from "@agnostic/registry";
import type { DaemonContext } from "./app.js";

/**
 * Lists every secret name agn knows about (provider keys, machine connections, active repos'
 * `.ag/mcp.yaml`, and any stored names the store can enumerate) with presence and source only.
 */
export async function secretRows(ctx: DaemonContext): Promise<SecretsResponse> {
  const store = await ctx.secretStore();
  const usedBy = new Map<string, string[]>();
  const addUse = (name: string, label: string) => {
    const list = usedBy.get(name) ?? [];
    if (!list.includes(label)) {
      list.push(label);
      usedBy.set(name, list);
    }
  };

  for (const variable of apiKeyVars()) {
    for (const harness of variable.usedBy) {
      addUse(variable.name, harness);
    }
  }
  for (const connection of await readConnections(ctx.paths.mcp).catch(() => [])) {
    for (const name of referencedSecrets([connection])) {
      addUse(name, `connection ${connection.name}`);
    }
  }
  for (const repo of ctx.ledger.repos.list()) {
    if (repo.kind === "home") {
      continue;
    }
    const config = await readMcpConfig(repo.path).catch(() => null);
    for (const name of referencedSecrets(config?.servers ?? [])) {
      addUse(name, `repo ${repo.name}`);
    }
  }
  for (const name of (await store.list()) ?? []) {
    if (!usedBy.has(name)) {
      usedBy.set(name, []);
    }
  }

  const secrets: SecretRow[] = await Promise.all(
    [...usedBy.entries()].map(async ([name, labels]) => {
      const stored = await store.get(name);
      const source = stored !== null ? "secret" : ctx.env[name] ? "environment" : null;
      return { name, set: source !== null, source, usedBy: labels };
    }),
  );
  return { store: store.kind, secrets };
}
