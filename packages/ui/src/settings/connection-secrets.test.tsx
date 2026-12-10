// @vitest-environment happy-dom
import type { ConnectionRow } from "@agnostic/core";
import { expect, it, vi } from "vitest";
import { TooltipProvider } from "../components/tooltip";
import { render } from "../test/render";
import { stubClient } from "../test/workspace-fixture";
import { ConnectionsSection } from "./connections-section";

const GITHUB: ConnectionRow = {
  name: "github",
  kind: "stdio",
  command: "npx",
  args: ["server"],
  env: { GITHUB_TOKEN: { kind: "env", name: "GH" } },
  repos: "all",
  secrets: [{ name: "GH", set: true }],
  delivery: [],
};

const LINEAR_BEARER: ConnectionRow = {
  name: "linear",
  kind: "remote",
  url: "https://mcp.linear.app/mcp",
  headers: { Authorization: { kind: "env", name: "TOKEN" } },
  repos: "all",
  secrets: [{ name: "TOKEN", set: false }],
  delivery: [],
};

// The daemon never answers a literal; the page must not echo one if it ever did.
const LEAKY: ConnectionRow = {
  name: "leaky",
  kind: "remote",
  url: "https://mcp.example.com/mcp",
  headers: { Authorization: { kind: "literal", value: "Bearer ghp_abc123SECRET" } },
  env: { API_KEY: { kind: "literal", value: "sk-live-SECRET" } },
  repos: "all",
  secrets: [],
  delivery: [],
} as ConnectionRow;

function draw(rows: ConnectionRow[]) {
  return render(
    <TooltipProvider>
      <ConnectionsSection
        client={stubClient()}
        rows={rows}
        file="/Users/you/.agnostic/mcp.yaml"
        bots={[]}
        botsError={null}
        repos={[]}
        error={null}
        onChanged={vi.fn()}
      />
    </TooltipProvider>,
  );
}

it("shows secret names with set or not set, and no header or env name or value", () => {
  const { container, unmount } = draw([LINEAR_BEARER, GITHUB]);
  const text = container.textContent ?? "";
  expect(text).toContain("$TOKEN not set");
  expect(text).toContain("$GH set");
  expect(text).not.toContain("Bearer");
  expect(text).not.toContain("Authorization");
  expect(text).not.toContain("GITHUB_TOKEN");
  unmount();
});

it("does not echo a literal value a daemon row carries", () => {
  const { container, unmount } = draw([LEAKY]);
  for (const text of [container.textContent ?? "", container.innerHTML]) {
    expect(text).not.toContain("ghp_abc123SECRET");
    expect(text).not.toContain("sk-live-SECRET");
  }
  unmount();
});
