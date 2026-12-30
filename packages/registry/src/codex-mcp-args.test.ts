import type { McpServer } from "@agnostic/core";
import { describe, expect, it } from "vitest";
import { codexMcpServerArgs } from "./codex-mcp-args.js";

describe("codexMcpServerArgs", () => {
  it("renders stdio command, args, literal env, and env_vars with no secret values", () => {
    const server: McpServer = {
      name: "linear",
      kind: "stdio",
      command: "/opt/bin/mcp-server",
      args: ["--flag", 'a "quoted" path'],
      env: {
        MODE: { kind: "literal", value: "read" },
        LINEAR_API_KEY: { kind: "env", name: "LINEAR_API_KEY" },
      },
    };
    expect(codexMcpServerArgs(server)).toEqual([
      "-c",
      'mcp_servers.linear.command="/opt/bin/mcp-server"',
      "-c",
      'mcp_servers.linear.args=["--flag", "a \\"quoted\\" path"]',
      "-c",
      'mcp_servers.linear.env={ MODE = "read" }',
      "-c",
      'mcp_servers.linear.env_vars=["LINEAR_API_KEY"]',
    ]);
  });

  it("renders remote url, literal http_headers, and env_http_headers", () => {
    const server: McpServer = {
      name: "github",
      kind: "remote",
      url: "https://mcp.github.example/mcp",
      headers: {
        "X-Mode": { kind: "literal", value: "readonly" },
        Authorization: { kind: "env", name: "GITHUB_TOKEN" },
      },
    };
    expect(codexMcpServerArgs(server)).toEqual([
      "-c",
      'mcp_servers.github.url="https://mcp.github.example/mcp"',
      "-c",
      'mcp_servers.github.http_headers={ X-Mode = "readonly" }',
      "-c",
      'mcp_servers.github.env_http_headers={ Authorization = "GITHUB_TOKEN" }',
    ]);
  });
});
