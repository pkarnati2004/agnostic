import { describe, expect, it } from "vitest";
import { looksLikeSecret } from "./looks-like-secret.js";

/** The table `looksLikeSecret` carries, copied here so a prefix silently dropped from it fails a test. */
const SECRET_PREFIXES = [
  "sk-",
  "sk_",
  "pk_",
  "ghp_",
  "gho_",
  "github_pat_",
  "xoxa-",
  "xoxb-",
  "xoxp-",
  "AKIA",
  "AIza",
  "ya29.",
  "eyJ",
  "glpat-",
  "npm_",
  "-----BEGIN",
];

describe("looksLikeSecret", () => {
  it("flags every prefix in its table, whatever follows it", () => {
    for (const prefix of SECRET_PREFIXES) {
      expect(looksLikeSecret(`${prefix}restofthevalue`)).toBe(true);
    }
  });

  it("flags a short key already committed to its issuer's prefix", () => {
    const key = "ghp_abcdefghijklmnop1234";
    expect(key).toHaveLength(24);
    expect(looksLikeSecret(key)).toBe(true);
  });

  it("knows the shapes a credential is issued in without a prefix", () => {
    expect(looksLikeSecret("da39a3ee5e6b4b0d3255bfef95601890afd80709")).toBe(true);
    // A JWT: three dot-separated parts, each base64url - flagged by its eyJ prefix already,
    // and it would clear the entropy bar on its own even if that prefix were not in the table.
    expect(
      looksLikeSecret(
        "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk",
      ),
    ).toBe(true);
  });

  it("treats 32 characters as the floor a random value must clear, prefix or not", () => {
    // 31 characters of high-entropy text: false by the length rule alone, not by its entropy.
    const short = "aZ9kLp3xQ7mN2vR8tY5wB1cD4fG6hJ0";
    expect(short).toHaveLength(31);
    expect(looksLikeSecret(short)).toBe(false);
  });

  it("flags a long random value with no prefix, and leaves ordinary text of that length", () => {
    const random = "aZ9kLp3xQ7mN2vR8tY5wB1cD4fG6hJ0k";
    expect(random).toHaveLength(32);
    expect(looksLikeSecret(random)).toBe(true);
    // Long enough, no whitespace, no prefix, not hex - and under four bits a character.
    expect(looksLikeSecret("config-value-for-the-build-server")).toBe(false);
  });

  it("reads a value word by word, so a header literal is judged by the token in it", () => {
    expect(looksLikeSecret("Bearer ghp_16C7e42F292c6912E7710c838347Ae178B4a")).toBe(true);
    expect(looksLikeSecret("Bearer aZ9kLp3xQ7mN2vR8tY5wB1cD4fG6hJ0k")).toBe(true);
    // Every word of each of these is short, low-entropy, or both.
    expect(looksLikeSecret("the quick brown fox jumps over")).toBe(false);
    expect(looksLikeSecret("config-value-for-the-build-server")).toBe(false);
  });

  it("leaves a setting, a url and a command alone", () => {
    expect(looksLikeSecret("info")).toBe(false);
    expect(looksLikeSecret("https://mcp.example.com/docs")).toBe(false);
    expect(looksLikeSecret("npx")).toBe(false);
    expect(looksLikeSecret("the quick brown fox jumps over")).toBe(false);
  });

  it("leaves a long path and a long url alone, and an empty value", () => {
    expect(looksLikeSecret("/Users/agent/repos/repos/repos/repos/repos/repos/repos")).toBe(false);
    expect(looksLikeSecret("https://mcp.example.com/tools/list/all/tools")).toBe(false);
    expect(looksLikeSecret("")).toBe(false);
  });
});
