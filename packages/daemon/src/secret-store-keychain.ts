import { ProcessError, type run as runProcess } from "@agnostic/core";
import type { Logger } from "./log.js";
import { SecretError, type SecretStore } from "./secret-store.js";

/** Absolute path so PATH never intercepts Keychain operations. */
const SECURITY_BIN = "/usr/bin/security";
const KEYCHAIN_SERVICE = "agnostic";
const TIMEOUT_MS = 10_000;
const ERR_NOT_FOUND = 44;
const ERR_INTERACTION_NOT_ALLOWED = 36;

/**
 * macOS login Keychain via `/usr/bin/security`. Writes pass the value as hex on `security -i`
 * stdin so no secret ever appears in process argv.
 */
export function keychainStore(run: typeof runProcess, log: Logger): SecretStore {
  return {
    kind: "keychain",
    async get(name) {
      try {
        const res = await run(
          SECURITY_BIN,
          ["find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", name, "-w"],
          { timeoutMs: TIMEOUT_MS },
        );
        return res.stdout.endsWith("\n") ? res.stdout.slice(0, -1) : res.stdout;
      } catch (cause) {
        if (exitCodeOf(cause) === ERR_NOT_FOUND) {
          return null;
        }
        throw mapKeychainError(name, "read", cause, log);
      }
    },
    async set(name, value) {
      const hex = Buffer.from(value, "utf8").toString("hex");
      const line = `add-generic-password -U -s ${KEYCHAIN_SERVICE} -a ${name} -X ${hex}\n`;
      try {
        const res = await run(SECURITY_BIN, ["-i"], { input: line, timeoutMs: TIMEOUT_MS });
        // `security -i` can exit 0 even when a subcommand printed an error to stderr.
        if (res.stderr.trim() !== "") {
          throw interactiveError(name, res.stderr, log);
        }
      } catch (cause) {
        if (cause instanceof SecretError) {
          throw cause;
        }
        throw mapKeychainError(name, "write", cause, log);
      }
    },
    async remove(name) {
      try {
        await run(SECURITY_BIN, ["delete-generic-password", "-s", KEYCHAIN_SERVICE, "-a", name], {
          timeoutMs: TIMEOUT_MS,
        });
        return true;
      } catch (cause) {
        if (exitCodeOf(cause) === ERR_NOT_FOUND) {
          return false;
        }
        throw mapKeychainError(name, "remove", cause, log);
      }
    },
    list: () => Promise.resolve(null),
  };
}

function exitCodeOf(cause: unknown): number | null {
  return cause instanceof ProcessError ? cause.exitCode : null;
}

function lockedError(name: string, cause?: unknown): SecretError {
  return new SecretError(`the login Keychain is locked while accessing ${name}`, {
    code: "secret-store-locked",
    hint: "Run `security unlock-keychain`, or set `secrets: { store: file }` in ~/.agnostic/config.yaml.",
    ...(cause === undefined ? {} : { cause }),
  });
}

function interactiveError(name: string, stderr: string, log: Logger): SecretError {
  if (/errSecInteractionNotAllowed|keychain is locked|code:\s*36\b/i.test(stderr)) {
    return lockedError(name);
  }
  log.warn("keychain write failed", { name });
  return new SecretError(`could not store ${name} in the login Keychain`, {
    code: "secret-store-failed",
    hint: "Check `security unlock-keychain`, or set `secrets: { store: file }` in ~/.agnostic/config.yaml.",
  });
}

function mapKeychainError(name: string, verb: string, cause: unknown, log: Logger): SecretError {
  if (exitCodeOf(cause) === ERR_INTERACTION_NOT_ALLOWED) {
    return lockedError(name, cause);
  }
  log.warn(`keychain ${verb} failed`, { name, exitCode: exitCodeOf(cause) ?? -1 });
  return new SecretError(`could not ${verb} ${name} in the login Keychain`, {
    code: "secret-store-failed",
    hint: "Check `security unlock-keychain`, or set `secrets: { store: file }` in ~/.agnostic/config.yaml.",
    cause,
  });
}
