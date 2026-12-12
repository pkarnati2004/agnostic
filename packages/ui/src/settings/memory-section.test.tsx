// @vitest-environment happy-dom
import type { MachineConfig, MemoryInitResponse } from "@agnostic/core";
import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { click, find, render, typeInto } from "../test/render";
import { stubClient } from "../test/workspace-fixture";
import { MemorySection } from "./memory-section";

const CONFIG = { memory: { path: "/Users/me/agnostic-memory" } } as MachineConfig;

const ANSWER: MemoryInitResponse = {
  path: "/Users/me/agnostic-memory",
  previous: null,
  writes: [
    { file: "/Users/me/agnostic-memory/inbox", action: "created" },
    { file: "/Users/me/agnostic-memory/README.md", action: "created" },
    { file: "/Users/me/agnostic-memory/bots", action: "kept" },
  ],
};

afterEach(() => {
  vi.useRealTimers();
});

async function settled(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function draw(path: string | null) {
  const memoryInit = vi.fn(() => Promise.resolve(ANSWER));
  const onConfig = vi.fn();
  const client = stubClient({
    memoryInit,
    config: () => Promise.resolve({ config: CONFIG, file: "/c.yaml" }),
  });
  const view = render(<MemorySection client={client} path={path} onConfig={onConfig} />);
  return { ...view, memoryInit, onConfig };
}

function button(container: HTMLElement, label: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find((one) => one.textContent === label);
  if (found === undefined) {
    throw new Error(`no button "${label}"`);
  }
  return found;
}

it("offers both ways to make a folder when none is set", () => {
  const { container, unmount } = draw(null);
  expect(container.textContent).toContain("Not set");
  button(container, "Create at ~/agnostic-memory");
  button(container, "Use this folder");
  unmount();
});

it("creates the default folder, lists what it created and hands the page the new config", async () => {
  const { container, memoryInit, onConfig, unmount } = draw(null);
  click(button(container, "Create at ~/agnostic-memory"));
  await settled();
  expect(memoryInit).toHaveBeenCalledWith({});
  expect(onConfig).toHaveBeenCalledWith({ config: CONFIG, file: "/c.yaml" });
  const lines = [...container.querySelectorAll("li")].map((line) => line.textContent);
  expect(lines).toEqual([
    "Created /Users/me/agnostic-memory/inbox",
    "Created /Users/me/agnostic-memory/README.md",
  ]);
  expect(container.textContent).toContain("/Users/me/agnostic-memory");
  expect(container.textContent).not.toContain("Not set");
  unmount();
});

it("takes the created lines down after eight seconds", async () => {
  vi.useFakeTimers();
  const { container, unmount } = draw(null);
  click(button(container, "Create at ~/agnostic-memory"));
  await settled();
  expect(container.querySelectorAll("li")).toHaveLength(2);
  await act(async () => {
    vi.advanceTimersByTime(8_000);
  });
  expect(container.querySelectorAll("li")).toHaveLength(0);
  unmount();
});

it("uses a typed absolute folder, and refuses a relative one without asking", async () => {
  const { container, memoryInit, unmount } = draw(null);
  const field = find<HTMLInputElement>(container, 'input[aria-label="Memory folder path"]');
  typeInto(field, "notes");
  click(button(container, "Use this folder"));
  expect(container.textContent).toContain("must be an absolute path");
  expect(memoryInit).not.toHaveBeenCalled();
  typeInto(field, "/Users/me/notes");
  click(button(container, "Use this folder"));
  await settled();
  expect(memoryInit).toHaveBeenCalledWith({ path: "/Users/me/notes" });
  unmount();
});

it("shows a set folder with a copy button and no init controls", () => {
  const { container, unmount } = draw("/Users/me/notes");
  expect(container.textContent).toContain("/Users/me/notes");
  find(container, 'button[aria-label="Copy the memory folder path"]');
  expect(container.textContent).not.toContain("Use this folder");
  unmount();
});
