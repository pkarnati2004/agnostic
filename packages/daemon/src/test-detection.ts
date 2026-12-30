import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Catalog, type LoadedCatalog, readCatalogFile } from "@agnostic/catalog";
import {
  type Billing,
  type Editor,
  formatProfileId,
  type HarnessId,
  type HarnessReport,
  type HostReport,
  type Profile,
  type RemoteReport,
  type ServiceReport,
} from "@agnostic/core";
import {
  harnessDefinition,
  harnessSupport,
  type LocalServer,
  planVendor,
} from "@agnostic/registry";
import type { CatalogStore } from "./catalog-store.js";
import type { Detection } from "./detection-cache.js";

// Not part of the package's exports: this is what a daemon test detects instead of a real machine.
export function fixtureProfile(
  model: string | null,
  opts: { harness?: HarnessId; billing?: Billing } = {},
): Profile {
  const harness = opts.harness ?? "claude-code";
  return {
    id: formatProfileId(harness, model, "native"),
    harness,
    model,
    route: "native",
    billing: opts.billing ?? "subscription",
    available: true,
    evidence: "binary",
    tier: 1,
  };
}

function fixtureReport(models: string[], harness: HarnessId): HarnessReport {
  const definition = harnessDefinition(harness);
  return {
    harness,
    name: definition.name,
    binary: definition.binary,
    path: `/opt/bin/${definition.binary}`,
    version: "2.0.0",
    login: "logged-in",
    billing: "subscription",
    tier: 1,
    support: harnessSupport(definition),
    models,
    modelSource: "probe",
    planVendor: planVendor(harness),
    limitSource: definition.limitSource,
    usageSource: definition.usageSource?.kind ?? null,
    limitCapture: "none",
    plan:
      planVendor(harness) === "claude"
        ? { value: "max20", source: "detected", known: true, confirmed: true, overridden: null }
        : null,
  };
}

/** The file the fixture catalog is read from, which a test daemon reloads as its bundled copy. */
export function fixtureCatalogPath(): string {
  return fileURLToPath(new URL("../../../tests/fixtures/catalog/complete.json", import.meta.url));
}

/** The catalog every daemon test runs against, so nothing here depends on the shipped snapshot. */
export async function fixtureCatalog(): Promise<Catalog> {
  const file = fixtureCatalogPath();
  const catalog = await readCatalogFile(file, { vendorOf: planVendor });
  if (catalog === null) {
    throw new Error(`the fixture catalog is missing: ${file}`);
  }
  return catalog;
}

/** One catalog that never changes, for a test that wires `realDetect` up by hand. */
export function fixtureCatalogStore(catalog: Catalog): CatalogStore {
  const loaded: LoadedCatalog = {
    catalog,
    origin: "bundled",
    path: fixtureCatalogPath(),
    problems: [],
  };
  return { current: () => loaded, reload: () => Promise.resolve(loaded) };
}

export function fixtureDetection(
  models: string[] = ["sonnet-4.5"],
  harnesses: HarnessId[] = ["claude-code"],
): Detection {
  return {
    harnesses: harnesses.map((harness) => fixtureReport(models, harness)),
    profiles: [null, ...models].map((model) => fixtureProfile(model)),
    tools: [],
    servers: [],
    detectedAt: new Date().toISOString(),
    pathVar: "/opt/bin",
  };
}

/** What a launch test detects: the two fake harnesses on PATH, and Pi installed nowhere. */
export function launchDetection(binDir: string, servers: LocalServer[]): Detection {
  const installed = (harness: HarnessId, binary: string, path: string | null): HarnessReport => ({
    harness,
    name: binary,
    binary,
    path,
    version: path === null ? null : "1.0.0",
    login: "logged-in",
    billing: "subscription",
    tier: 1,
    support: harnessSupport(harnessDefinition(harness)),
    models: [],
    modelSource: "none",
    planVendor: null,
    limitSource: null,
    usageSource: harnessDefinition(harness).usageSource?.kind ?? null,
    plan: null,
    limitCapture: "none",
  });
  return {
    harnesses: [
      installed("claude-code", "claude", join(binDir, "claude")),
      installed("codex", "codex", join(binDir, "codex")),
      installed("pi", "pi", null),
    ],
    profiles: [fixtureProfile(null)],
    tools: [],
    servers,
    detectedAt: new Date().toISOString(),
    pathVar: binDir,
  };
}

/** One editor of each kind, so an open test can check both argv shapes without a real editor. */
export const fixtureEditors: Editor[] = [
  { id: "vscode", name: "Visual Studio Code", via: "path", path: "/opt/bin/code" },
  { id: "cursor", name: "Cursor", via: "app", path: "/Applications/Cursor.app" },
];

/** A host no test probes: `pmset` and `systemctl` never run under the suite. */
export const NO_HOST: HostReport = {
  platform: "other",
  container: false,
  awake: "unknown",
  awakeDetail: "test daemon",
};

/** A machine with no login service, so no route test asks launchctl or systemctl anything. */
export const NO_SERVICE: ServiceReport = {
  platform: "launchd",
  installed: false,
  file: null,
  loaded: false,
  runsThisDaemon: false,
};

/** A machine with no Tailscale remote forward, so no route test calls `tailscale`. */
export const NO_REMOTE: RemoteReport = {
  tailscale: "missing",
  enabled: false,
  url: null,
};
