import { describe, expect, it } from "vitest";
import { doctorCommand } from "./commands/doctor.js";
import { doctorResponse, harnessReport } from "./commands/doctor-fixture.js";
import { createTestContext } from "./test-context.js";

describe("agn doctor secrets and connections", () => {
  it("prints set provider keys with their source, secret store, and connections", async () => {
    const response = doctorResponse({
      harnesses: [harnessReport({})],
      secretStore: "keychain",
      keys: [
        { name: "OPENROUTER_API_KEY", set: true, source: "secret", usedBy: ["pi"] },
        { name: "GEMINI_API_KEY", set: true, source: "environment", usedBy: ["gemini"] },
        { name: "OPENAI_API_KEY", set: false, source: null, usedBy: ["codex"] },
      ],
      connections: [
        {
          name: "linear",
          kind: "remote",
          url: "https://mcp.linear.app/mcp",
          headers: { Authorization: { kind: "env", name: "LINEAR_API_KEY" } },
          repos: ["api"],
          secrets: [{ name: "LINEAR_API_KEY", set: true }],
          delivery: [
            { harness: "claude-code", available: true },
            { harness: "pi", available: false },
          ],
        },
      ],
    });
    const cli = createTestContext({ client: { doctor: () => Promise.resolve(response) } });
    await doctorCommand(cli.ctx).parseAsync([], { from: "user" });
    expect(cli.out).toContain("keys: OPENROUTER_API_KEY  set (secret)");
    expect(cli.out).toContain("keys: GEMINI_API_KEY  set (environment)");
    expect(cli.out.some((line) => line.includes("OPENAI_API_KEY"))).toBe(false);
    expect(cli.out).toContain("secrets: keychain");
    expect(cli.out).toContain("connections:");
    expect(cli.out).toContain(
      "  linear  remote  repos: api  LINEAR_API_KEY set  not available for pi",
    );
  });
});
