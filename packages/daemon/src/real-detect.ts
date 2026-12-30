import { type Catalog, entitlement, type PlanRow } from "@agnostic/catalog";
import type { AgnosticPaths, Editor, HarnessReport, Plan, PlanOption, Plans } from "@agnostic/core";
import {
  detectEditors,
  detectHarnesses,
  detectLocalServers,
  detectTools,
  enumerateProfiles,
  type HarnessStatus,
  harnessDefinition,
  harnessSupport,
  planVendor,
  resolvePlan,
} from "@agnostic/registry";
import type { CatalogStore } from "./catalog-store.js";
import { readDaemonConfig } from "./daemon-config.js";
import type { Detection } from "./detection-cache.js";
import { limitCapture } from "./limit-capture.js";
import { providerEnv } from "./provider-env.js";
import type { SecretStore } from "./secret-store.js";

/**
 * The real thing, in the environment `agnd` was started from: `detectHarnesses` already asks each
 * installed tier-1 harness for its own model list and reads its plan, so this only joins the
 * result to the catalog and flattens it for the wire. config.yaml is read per run, because
 * `agn doctor --plan` writes it between runs.
 */
export function realDetect(
  env: Record<string, string>,
  home: string,
  paths: AgnosticPaths,
  store: CatalogStore,
  secretStore?: () => Promise<SecretStore>,
): () => Promise<Detection> {
  return async () => {
    const { plans, hooks } = await readDaemonConfig(paths);
    // Read per run rather than captured: an update lands in the middle of a daemon's life.
    const { catalog } = store.current();
    const effectiveEnv =
      secretStore === undefined ? env : await providerEnv(env, await secretStore());
    const statuses = await detectHarnesses({ env: effectiveEnv, home, models: catalog.models });
    const servers = await detectLocalServers();
    const scope = { home: effectiveEnv.HOME ?? home, env: effectiveEnv, paths, config: hooks };
    return {
      harnesses: await Promise.all(
        statuses.map(async (status) => ({
          ...toReport(status, plans, catalog),
          limitCapture: await limitCapture(status.harness, status.path !== null, scope),
        })),
      ),
      profiles: enumerateProfiles({
        statuses,
        env: effectiveEnv,
        servers,
        models: catalog.models,
        entitlements: catalog.entitlements,
        catalogPlans: catalog.plans,
        configPlans: plans,
      }),
      tools: await detectTools({ env: effectiveEnv, home }),
      servers,
      detectedAt: new Date().toISOString(),
      pathVar: effectiveEnv.PATH ?? "",
    };
  };
}

export function planOptions(rows: PlanRow[]): PlanOption[] {
  return rows.map((row) => ({ vendor: row.vendor, id: row.id, displayName: row.displayName }));
}

/** The editors of the machine the daemon runs on, which is the machine the user is sitting at. */
export function realDetectEditors(
  env: Record<string, string>,
  home: string,
): () => Promise<Editor[]> {
  return () => detectEditors({ env, home });
}

function toReport(
  status: HarnessStatus,
  plans: Plans,
  catalog: Catalog,
): Omit<HarnessReport, "limitCapture"> {
  return {
    harness: status.harness,
    name: status.name,
    binary: status.binary,
    path: status.path,
    version: status.version,
    login: status.login,
    billing: status.billing,
    tier: status.tier,
    support: harnessSupport(harnessDefinition(status.harness)),
    models: status.models?.models ?? [],
    modelSource: status.models?.origin ?? "none",
    planVendor: planVendor(status.harness),
    limitSource: harnessDefinition(status.harness).limitSource,
    usageSource: harnessDefinition(status.harness).usageSource?.kind ?? null,
    plan: planReport(status, plans, catalog),
  };
}

/** A detected plan the catalog knows wins over config.yaml, and doctor says which one it shows. */
function planReport(status: HarnessStatus, plans: Plans, catalog: Catalog): HarnessReport["plan"] {
  const vendor = planVendor(status.harness);
  if (vendor === null) {
    return null;
  }
  const choice = resolvePlan(status.plan, plans[vendor], vendor, catalog.plans);
  if (choice === null) {
    return null;
  }
  return {
    ...choice,
    // The harness's own files are the confirmation; a plan only config.yaml claims is confirmed
    // by the models the harness offers, and contradicted when one of them needs another plan.
    confirmed: choice.source === "detected" || !contradicts(status, choice.value, catalog),
  };
}

/** A model the plan cannot run at all, yet the harness lists it: the plan on file is out of date. */
function contradicts(status: HarnessStatus, plan: Plan, catalog: Catalog): boolean {
  return (status.models?.models ?? []).some(
    (model) => entitlement(catalog, status.harness, model, plan) === "unavailable",
  );
}
