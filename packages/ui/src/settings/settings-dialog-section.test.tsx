// @vitest-environment happy-dom

import type { ConfigResponse, MachineConfig } from "@agnostic/core";
import { act } from "react";
import { expect, it, vi } from "vitest";
import { TooltipProvider } from "../components/tooltip";
import { createAppearanceRoot } from "../styles/appearance-root";
import { click, find, render, typeInto } from "../test/render";
import { stubClient } from "../test/workspace-fixture";
import { LINEAR } from "./connection-fixture";
import { SettingsDialog } from "./settings-dialog";

const CONFIG = {
  appearance: { theme: "rosewood", mode: "system" },
  terminal: { font: null, size: 13 },
  memory: { path: null },
  notifications: { queue: false },
  budget: { dailyUsd: null, weeklyUsd: null },
  plans: {},
  hooks: { claudeStatusline: "user" },
} as unknown as MachineConfig;

const MEDIA = {
  matches: false,
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
} as unknown as MediaQueryList;

const settle = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

it("opens at Connections with the search cleared, and draws the rows it read", async () => {
  const client = stubClient({
    config: () => Promise.resolve({ config: CONFIG, file: "/c.yaml" }),
    listConnections: () =>
      Promise.resolve({ connections: [LINEAR], file: "/Users/you/.agnostic/mcp.yaml" }),
  });
  const root = createAppearanceRoot(document.documentElement, MEDIA, localStorage);
  const dialog = (section: "connections" | null, isOpen: boolean) => (
    <TooltipProvider>
      <SettingsDialog
        open={isOpen}
        onOpenChange={vi.fn()}
        section={section}
        client={client}
        root={root}
        health={null}
        connection="live"
        profiles={[]}
        repos={[]}
        bots={null}
        botsError={null}
        onBotsChanged={vi.fn()}
        onConfig={vi.fn()}
      />
    </TooltipProvider>
  );
  const view = render(dialog(null, true));
  await settle();
  const search = () => find<HTMLInputElement>(document.body, 'input[aria-label="Search settings"]');
  typeInto(search(), "theme");
  expect(search().value).toBe("theme");
  view.update(dialog(null, false));
  view.update(dialog("connections", true));
  await settle();
  expect(search().value).toBe("");
  expect(document.body.querySelector("h3")?.textContent).toBe("Connections");
  expect(document.body.querySelector('[data-connection="linear"]')).not.toBeNull();
  view.unmount();
});

function button(label: string): HTMLButtonElement {
  const found = [...document.body.querySelectorAll("button")].find(
    (one) => one.textContent === label,
  );
  if (found === undefined) {
    throw new Error(`no button "${label}"`);
  }
  return found;
}

function memoryDialog(config: () => Promise<ConfigResponse>, onConfig = vi.fn()) {
  const memoryInit = vi.fn(() =>
    Promise.resolve({ path: "/Users/me/agnostic-memory", previous: null, writes: [] }),
  );
  const client = stubClient({ config, memoryInit });
  const root = createAppearanceRoot(document.documentElement, MEDIA, localStorage);
  const view = render(
    <TooltipProvider>
      <SettingsDialog
        open
        onOpenChange={vi.fn()}
        section="memory"
        client={client}
        root={root}
        health={null}
        connection="live"
        profiles={[]}
        repos={[]}
        bots={null}
        botsError={null}
        onBotsChanged={vi.fn()}
        onConfig={onConfig}
      />
    </TooltipProvider>,
  );
  return { ...view, memoryInit, onConfig };
}

it("keeps the new folder after an init when the user leaves Memory and comes back", async () => {
  const SET = { ...CONFIG, memory: { path: "/Users/me/agnostic-memory" } } as MachineConfig;
  const answers = [CONFIG, SET];
  const config = () =>
    Promise.resolve({ config: answers.shift() ?? SET, file: "/c.yaml" } as ConfigResponse);
  const { memoryInit, onConfig, unmount } = memoryDialog(config);
  await settle();
  click(button("Create at ~/agnostic-memory"));
  await settle();
  await settle();
  expect(memoryInit).toHaveBeenCalledWith({});
  expect(onConfig).toHaveBeenLastCalledWith(SET);
  click(button("Appearance"));
  click(button("Memory"));
  const text = document.body.textContent ?? "";
  expect(text).toContain("/Users/me/agnostic-memory");
  expect(text).not.toContain("Not set");
  expect(text).not.toContain("Create at ~/agnostic-memory");
  unmount();
});

it("draws neither Not set nor Create until config.yaml answers", async () => {
  let answer: (value: ConfigResponse) => void = () => undefined;
  const config = () =>
    new Promise<ConfigResponse>((done) => {
      answer = done;
    });
  const { unmount } = memoryDialog(config);
  await settle();
  const before = document.body.textContent ?? "";
  expect(before).toContain("Loading…");
  expect(before).not.toContain("Not set");
  const labels = [...document.body.querySelectorAll("button")].map((one) => one.textContent);
  expect(labels).not.toContain("Create at ~/agnostic-memory");
  answer({ config: CONFIG, file: "/c.yaml" });
  await settle();
  expect(document.body.textContent).toContain("Not set");
  unmount();
});
