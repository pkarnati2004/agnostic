import type { SecretStoreKind } from "@agnostic/core";
import type { SecretStore } from "./secret-store.js";

/** In-memory secret store for tests: never touches the real macOS Keychain or disk. */
export function fakeSecretStore(
  initial: Record<string, string> = {},
  kind: SecretStoreKind = "file",
): SecretStore {
  const values = new Map(Object.entries(initial));
  return {
    kind,
    get: (name) => Promise.resolve(values.get(name) ?? null),
    set: (name, value) => {
      values.set(name, value);
      return Promise.resolve();
    },
    remove: (name) => Promise.resolve(values.delete(name)),
    list: () => Promise.resolve(kind === "keychain" ? null : [...values.keys()].sort()),
  };
}
