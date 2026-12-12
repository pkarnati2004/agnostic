// Plain string checks with no imports, so the web page can warn before the daemon refuses.

/** Prefixes the issuers document; a value carrying one is a credential, whatever its entropy. */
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

const RANDOM_MIN_LENGTH = 32;

/** Measured over one word, so "aaaa…" and the words of a passphrase all stay literals. */
const RANDOM_MIN_ENTROPY = 4;

const HEX_DIGEST = /^[0-9a-fA-F]{32,}$/;

/**
 * What agn refuses to copy into a config file it writes. It is a guess, and it is meant to be a
 * loose one: a literal wrongly called a secret costs the user one `$NAME`, a secret written into
 * three files costs them the secret.
 */
export function looksLikeSecret(value: string): boolean {
  return value.split(/\s+/).some((word) => word.length > 0 && wordLooksLikeSecret(word));
}

/** One word at a time, so a header written whole - `Bearer ghp_…` - is judged by the token in it. */
function wordLooksLikeSecret(word: string): boolean {
  if (SECRET_PREFIXES.some((prefix) => word.startsWith(prefix))) {
    return true;
  }
  if (word.length < RANDOM_MIN_LENGTH) {
    return false;
  }
  // A 32-character digest tops out below 4 bits per character, and no setting is written as one.
  return HEX_DIGEST.test(word) || entropy(word) >= RANDOM_MIN_ENTROPY;
}

function entropy(value: string): number {
  const counts = new Map<string, number>();
  for (const character of value) {
    counts.set(character, (counts.get(character) ?? 0) + 1);
  }
  let bits = 0;
  for (const count of counts.values()) {
    const share = count / value.length;
    bits -= share * Math.log2(share);
  }
  return bits;
}
