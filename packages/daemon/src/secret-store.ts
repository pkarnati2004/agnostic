import {
  type AgnosticPaths,
  CoreError,
  type CoreErrorOptions,
  type MachineConfig,
  type run as runProcess,
  type SecretStoreKind,
} from "@agnostic/core";
import type { Logger } from "./log.js";
import { fileStore } from "./secret-store-file.js";
import { keychainStore } from "./secret-store-keychain.js";

export class SecretError extends CoreError {
  constructor(message: string, opts: CoreErrorOptions) {
    super(message, opts);
    this.name = "SecretError";
  }
}

export type SecretStore = {
  kind: SecretStoreKind;
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
  remove(name: string): Promise<boolean>;
  /** Null when the store cannot enumerate stored names (macOS Keychain). */
  list(): Promise<string[] | null>;
};

export function secretStoreKind(
  config: MachineConfig["secrets"],
  platform: NodeJS.Platform,
): SecretStoreKind {
  return config.store ?? (platform === "darwin" ? "keychain" : "file");
}

export function createSecretStore(
  kind: SecretStoreKind,
  deps: { paths: AgnosticPaths; run: typeof runProcess; log: Logger },
): SecretStore {
  return kind === "keychain"
    ? keychainStore(deps.run, deps.log)
    : fileStore(deps.paths.secrets, deps.log);
}
