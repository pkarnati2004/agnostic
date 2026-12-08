import { describe, expect, it } from "vitest";
import { renderService } from "./daemon-service.js";
import type { ServiceSpec } from "./daemon-service-manager.js";

const SPEC: ServiceSpec = {
  argv: ["/usr/bin/node", "/Users/a b/<x>&y/agnd.js", "run"],
  env: { PATH: "/usr/bin:/a<b", HOME: "/Users/dev", AGNOSTIC_HOME: "/Users/dev/.agnostic" },
  logFile: "/Users/dev/.agnostic/logs/agnd.log",
  workingDirectory: "/Users/dev",
};

/**
 * A minimal well-formedness check for the plist's subset of XML: tags nest and close, text holds
 * no bare `<` or `&`. Returns the text of every element, in order, so a test can read values.
 */
function parseXml(text: string): { tag: string; text: string }[] {
  const body = text.replace(/^<\?xml[^>]*\?>\s*/, "").replace(/<!DOCTYPE[^>]*>\s*/, "");
  const stack: string[] = [];
  const out: { tag: string; text: string }[] = [];
  let last = "";
  for (const token of body.match(/<[^<>]+>|[^<>]+/g) ?? []) {
    if (!token.startsWith("<")) {
      if (/&(?!(amp|lt|gt|quot|apos);)/.test(token)) {
        throw new Error(`bare ampersand in ${token}`);
      }
      last = token;
      continue;
    }
    if (token.endsWith("/>")) {
      out.push({ tag: token.slice(1, -2), text: "" });
    } else if (token.startsWith("</")) {
      const name = token.slice(2, -1);
      if (stack.pop() !== name) {
        throw new Error(`mismatched </${name}>`);
      }
      out.push({ tag: name, text: last });
    } else {
      stack.push(token.slice(1, -1).split(" ")[0] ?? "");
      last = "";
    }
  }
  if (stack.length > 0) {
    throw new Error(`unclosed <${stack.at(-1)}>`);
  }
  return out;
}

describe("the launchd plist as XML", () => {
  const text = renderService("launchd", SPEC);

  it("is well formed with a path holding a space, & and <", () => {
    expect(() => parseXml(text)).not.toThrow();
    expect(text).toContain("<string>/Users/a b/&lt;x&gt;&amp;y/agnd.js</string>");
    expect(text).toContain("<string>/usr/bin:/a&lt;b</string>");
    expect(text.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n')).toBe(true);
    expect(text).toContain('<plist version="1.0">');
  });

  it("flags a broken document, so the check above means something", () => {
    expect(() => parseXml("<plist><dict></plist>")).toThrow();
    expect(() => parseXml("<plist><string>a & b</string></plist>")).toThrow();
  });

  it("holds the label, RunAtLoad and the throttle as values", () => {
    const elements = parseXml(text);
    expect(elements.filter((el) => el.tag === "string").map((el) => el.text)).toContain(
      "dev.agnostic.agnd",
    );
    expect(elements.some((el) => el.tag === "true")).toBe(true);
    expect(elements.filter((el) => el.tag === "integer").map((el) => el.text)).toEqual(["10"]);
  });

  it("writes the log path under the state directory for both streams, and no key in the env", () => {
    const logs = text.match(/<string>[^<]*\/logs\/agnd\.log<\/string>/g) ?? [];
    expect(logs).toHaveLength(2);
    expect(text).not.toMatch(/API_KEY|TOKEN|SECRET/);
  });
});
