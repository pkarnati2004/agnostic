import { Readable } from "node:stream";
import type { SecretsResponse } from "@agnostic/core";
import { describe, expect, it, vi } from "vitest";
import { createTestContext } from "../test-context.js";
import { secretCommand } from "./secret.js";

describe("agn secret", () => {
  it("sets a secret from piped stdin stripping one trailing newline", async () => {
    const setSecret = vi.fn(async (name: string) => ({ name, store: "keychain" as const }));
    const cli = createTestContext({ client: { setSecret } });
    cli.ctx.stdin = Readable.from(["my-token-value\n"]);
    await secretCommand(cli.ctx).parseAsync(["set", "LINEAR_API_KEY"], { from: "user" });
    expect(setSecret).toHaveBeenCalledWith("LINEAR_API_KEY", "my-token-value");
    expect(cli.out).toEqual(["set LINEAR_API_KEY (keychain)"]);
  });

  it("reads from injected secret reader for interactive TTY prompts", async () => {
    const setSecret = vi.fn(async (name: string) => ({ name, store: "file" as const }));
    const cli = createTestContext({ client: { setSecret } });
    await secretCommand(cli.ctx, async () => "tty-val").parseAsync(["set", "MY_KEY"], {
      from: "user",
    });
    expect(setSecret).toHaveBeenCalledWith("MY_KEY", "tty-val");
    expect(cli.out).toEqual([`set MY_KEY (file ${cli.ctx.paths.secrets})`]);
  });

  it("lists secrets with store kind, state and usedBy, and supports --json", async () => {
    const response: SecretsResponse = {
      store: "keychain",
      secrets: [
        { name: "LINEAR_API_KEY", set: true, source: "secret", usedBy: ["connection linear"] },
        { name: "OPENROUTER_API_KEY", set: true, source: "environment", usedBy: ["pi"] },
        { name: "GEMINI_API_KEY", set: false, source: null, usedBy: ["gemini"] },
      ],
    };
    const cli = createTestContext({ client: { listSecrets: async () => response } });
    await secretCommand(cli.ctx).parseAsync(["list"], { from: "user" });
    expect(cli.out[0]).toBe("store: keychain");
    expect(cli.out.join("\n")).toContain("LINEAR_API_KEY");
    expect(cli.out.join("\n")).toContain("set (environment)");
    expect(cli.out.join("\n")).toContain("not set");

    const jsonCli = createTestContext({ client: { listSecrets: async () => response } });
    jsonCli.ctx.json = true;
    await secretCommand(jsonCli.ctx).parseAsync(["list"], { from: "user" });
    expect(JSON.parse(jsonCli.out.join("\n"))).toEqual(response);
  });

  it("removes a secret", async () => {
    const removeSecret = vi.fn(async (name: string) => ({ name, store: "keychain" as const }));
    const cli = createTestContext({ client: { removeSecret } });
    await secretCommand(cli.ctx).parseAsync(["remove", "LINEAR_API_KEY"], { from: "user" });
    expect(removeSecret).toHaveBeenCalledWith("LINEAR_API_KEY");
    expect(cli.out).toEqual(["removed LINEAR_API_KEY"]);
  });
});
