import { z } from "zod";

/** Environment-variable names agn accepts as secrets: same shape as `$NAME` in `mcp.yaml`. */
export const SecretNameSchema = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/);

/**
 * Variables that belong to the shell, tmux, or agn itself: letting a secret override them would
 * break launches or hijack agn's own paths and hook headers.
 */
export const RESERVED_SECRET_NAMES: readonly RegExp[] = [
  /^(PATH|HOME|SHELL|USER|LOGNAME|LANG|LC_ALL|TMPDIR)$/,
  /^TMUX($|_)/,
  /^AGN_/,
  /^AGNOSTIC_/,
];

export function isReservedSecretName(name: string): boolean {
  return RESERVED_SECRET_NAMES.some((pattern) => pattern.test(name));
}

export const SECRET_MAX_BYTES = 8_192;

/** Single-line, non-empty, up to 8 KiB UTF-8, and no NUL byte: safe for env and Keychain hex. */
export function isValidSecretValue(value: string): boolean {
  const bytes = Buffer.byteLength(value, "utf8");
  if (bytes === 0 || bytes > SECRET_MAX_BYTES) {
    return false;
  }
  return !value.includes("\n") && !value.includes("\r") && !value.includes("\0");
}

export const SecretStoreKindSchema = z.enum(["keychain", "file"]);
export type SecretStoreKind = z.infer<typeof SecretStoreKindSchema>;

export type SecretSource = "secret" | "environment" | null;

export type SecretRow = {
  name: string;
  set: boolean;
  source: SecretSource;
  /** Harness ids, `connection <name>`, or `repo <name>`. */
  usedBy: string[];
};

export type SecretsResponse = { store: SecretStoreKind; secrets: SecretRow[] };

/** Length and line checks run by hand in the route so a refused value is never echoed by zod. */
export const SetSecretRequestSchema = z.strictObject({ value: z.string() });
export type SetSecretRequest = z.infer<typeof SetSecretRequestSchema>;

export type SecretResponse = { name: string; store: SecretStoreKind };
