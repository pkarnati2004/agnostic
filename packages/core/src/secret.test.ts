import { describe, expect, it } from "vitest";
import {
  isReservedSecretName,
  isValidSecretValue,
  SECRET_MAX_BYTES,
  SecretNameSchema,
} from "./secret.js";

describe("SecretNameSchema", () => {
  it("accepts standard environment variable names", () => {
    expect(SecretNameSchema.safeParse("LINEAR_API_KEY").success).toBe(true);
    expect(SecretNameSchema.safeParse("_TOKEN_2").success).toBe(true);
  });

  it("refuses digits first, dashes, spaces, and empty strings", () => {
    for (const bad of ["", "1KEY", "MY-KEY", "A B", "A=B"]) {
      expect(SecretNameSchema.safeParse(bad).success, bad).toBe(false);
    }
  });
});

describe("isReservedSecretName", () => {
  it("refuses shell, tmux, and agn variables", () => {
    for (const name of [
      "PATH",
      "HOME",
      "SHELL",
      "TMUX",
      "TMUX_TMPDIR",
      "AGN_TASK_ID",
      "AGNOSTIC_HOME",
    ]) {
      expect(isReservedSecretName(name), name).toBe(true);
    }
    expect(isReservedSecretName("OPENROUTER_API_KEY")).toBe(false);
    expect(isReservedSecretName("LINEAR_API_KEY")).toBe(false);
  });
});

describe("isValidSecretValue", () => {
  it("accepts non-empty single-line values up to the byte limit", () => {
    expect(isValidSecretValue("secret-value")).toBe(true);
    expect(isValidSecretValue("x".repeat(SECRET_MAX_BYTES))).toBe(true);
  });

  it("refuses empty values, newlines, NUL bytes, and values past the byte limit", () => {
    expect(isValidSecretValue("")).toBe(false);
    expect(isValidSecretValue("a\nb")).toBe(false);
    expect(isValidSecretValue("a\rb")).toBe(false);
    expect(isValidSecretValue("a\0b")).toBe(false);
    expect(isValidSecretValue("x".repeat(SECRET_MAX_BYTES + 1))).toBe(false);
  });
});
