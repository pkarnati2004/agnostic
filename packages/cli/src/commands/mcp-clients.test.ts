import { type Client, ClientLimitsSchema } from "@agnostic/core";
import { describe, expect, it, vi } from "vitest";
import { createTestContext } from "../test-context.js";
import { mcpClientsCommand } from "./mcp-clients.js";

const CLIENT: Client = {
  id: "c100000001",
  name: "rakazo",
  limits: ClientLimitsSchema.parse({ readOnly: true, allowBotRun: false }),
  createdAt: "2026-10-01T10:00:00.000Z",
  lastUsedAt: null,
  revokedAt: null,
};

describe("agn mcp clients", () => {
  it("adds a client, prints token once on stdout and notice on stderr", async () => {
    const addClient = vi.fn(async () => ({ client: CLIENT, token: "agnc_tok123" }));
    const cli = createTestContext({ client: { addClient } });
    await mcpClientsCommand(cli.ctx).parseAsync(["add", "rakazo", "--read-only"], {
      from: "user",
    });
    expect(addClient).toHaveBeenCalledWith({ name: "rakazo", limits: { readOnly: true } });
    expect(cli.out).toEqual(["client rakazo added", "agnc_tok123"]);
    expect(cli.err).toEqual(["Shown once; store it in the client's settings."]);
  });

  it("lists clients with limits and state, and revokes by name", async () => {
    const cli = createTestContext({
      client: {
        listClients: async () => ({ clients: [CLIENT] }),
        listRepos: async () => ({ repos: [], cursor: 0 }),
        revokeClient: async () => ({
          client: { ...CLIENT, revokedAt: "2026-10-01T11:00:00.000Z" },
        }),
      },
    });
    await mcpClientsCommand(cli.ctx).parseAsync(["list"], { from: "user" });
    expect(cli.out.join("\n")).toContain("rakazo");
    expect(cli.out.join("\n")).toContain("read-only");
    expect(cli.out.join("\n")).toContain("active");

    cli.out.length = 0;
    await mcpClientsCommand(cli.ctx).parseAsync(["revoke", "rakazo"], { from: "user" });
    expect(cli.out).toEqual([
      "revoked rakazo; its next call is refused; running tasks keep running",
    ]);
  });
});
