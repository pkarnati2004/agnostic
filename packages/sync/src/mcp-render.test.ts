import type { McpServer } from "@agnostic/core";
import { describe, expect, it } from "vitest";
import { renderMcpFile } from "./mcp-render.js";

const SERVERS: McpServer[] = [
  {
    name: "linear",
    kind: "remote",
    url: "https://mcp.linear.app/mcp",
    headers: { Authorization: { kind: "env", name: "LINEAR_API_KEY" } },
  },
];

describe("renderMcpFile", () => {
  it("renders mcp-json with env references and no secret values", () => {
    const text = renderMcpFile("mcp-json", SERVERS);
    expect(JSON.parse(text)).toEqual({
      mcpServers: {
        linear: {
          type: "http",
          url: "https://mcp.linear.app/mcp",
          headers: { Authorization: "$" + "{LINEAR_API_KEY}" },
        },
      },
    });
  });

  it("renders opencode-json with {env:NAME} references", () => {
    const text = renderMcpFile("opencode-json", SERVERS);
    expect(JSON.parse(text)).toEqual({
      $schema: "https://opencode.ai/config.json",
      mcp: {
        linear: {
          type: "remote",
          url: "https://mcp.linear.app/mcp",
          enabled: true,
          headers: { Authorization: "{env:LINEAR_API_KEY}" },
        },
      },
    });
  });

  it("refuses codex-toml which uses -c flags instead of a file", () => {
    expect(() => renderMcpFile("codex-toml", SERVERS)).toThrow(/per-run file rendering/);
  });
});
