import { parse, YAMLParseError } from "yaml";
import type { z } from "zod";
import { describeIssues } from "./describe-issues.js";
import { ConfigError } from "./error.js";

const FENCE = "---";

export type FrontMatterFault = "no-opening-fence" | "no-closing-fence" | "invalid";

/** Who is reading: the error code, the file named in messages, and a next step per fault. */
export type FrontMatterSource = {
  file: string;
  code: string;
  /** Opens the no-fence message, e.g. "the note". */
  subject: string;
  hint: (fault: FrontMatterFault) => string;
};

/**
 * Splits a `---` fenced yaml header from the markdown below it and validates the header. Lines
 * split on CRLF too, so a file saved by a Windows editor still parses.
 */
export function parseFrontMatter<T>(
  text: string,
  schema: z.ZodType<T>,
  source: FrontMatterSource,
): { front: T; body: string[] } {
  const lines = text.split(/\r?\n/);
  if (lines[0] !== FENCE) {
    throw fail(
      source,
      "no-opening-fence",
      `${source.subject} must open with a ${FENCE} front-matter fence`,
    );
  }
  const close = lines.indexOf(FENCE, 1);
  if (close === -1) {
    throw fail(source, "no-closing-fence", `the front matter has no closing ${FENCE}`);
  }
  const front = validate(readYaml(lines.slice(1, close).join("\n"), source), schema, source);
  return { front, body: lines.slice(close + 1) };
}

function readYaml(text: string, source: FrontMatterSource): unknown {
  try {
    return parse(text);
  } catch (cause) {
    if (!(cause instanceof YAMLParseError)) {
      throw cause;
    }
    throw fail(source, "invalid", `the front matter is not valid yaml: ${cause.message}`, cause);
  }
}

function validate<T>(value: unknown, schema: z.ZodType<T>, source: FrontMatterSource): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const message = `the front matter is not valid: ${describeIssues(parsed.error)}`;
    throw fail(source, "invalid", message, parsed.error);
  }
  return parsed.data;
}

function fail(
  source: FrontMatterSource,
  fault: FrontMatterFault,
  message: string,
  cause?: unknown,
): ConfigError {
  return new ConfigError(`${source.file}: ${message}`, {
    code: source.code,
    hint: source.hint(fault),
    file: source.file,
    cause,
  });
}
