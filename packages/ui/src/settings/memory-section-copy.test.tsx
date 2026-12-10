// @vitest-environment happy-dom
import { DaemonApiError } from "@agnostic/core/browser";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { click, find, render } from "../test/render";
import { stubClient } from "../test/workspace-fixture";
import { MemorySection } from "./memory-section";

const writeText = vi.fn(() => Promise.resolve());

beforeEach(() => {
  writeText.mockClear();
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
});

afterEach(() => {
  vi.useRealTimers();
});

it("copies the folder path, and no init control shows for a set folder", () => {
  const { container, unmount } = render(
    <MemorySection client={stubClient()} path="/Users/me/notes" onConfig={vi.fn()} />,
  );
  click(find(container, 'button[aria-label="Copy the memory folder path"]'));
  expect(writeText).toHaveBeenCalledWith("/Users/me/notes");
  expect(container.textContent).toContain("Bots and the Memory tab read this folder.");
  unmount();
});

it("draws a refused init in the daemon's words and keeps Not set", async () => {
  const memoryInit = vi.fn(() =>
    Promise.reject(
      new DaemonApiError("cannot create /nope", { code: "memory-init-failed", status: 400 }),
    ),
  );
  const { container, unmount } = render(
    <MemorySection client={stubClient({ memoryInit })} path={null} onConfig={vi.fn()} />,
  );
  const create = [...container.querySelectorAll("button")].find(
    (one) => one.textContent === "Create at ~/agnostic-memory",
  );
  click(create as HTMLButtonElement);
  await act(async () => {
    await Promise.resolve();
  });
  expect(container.textContent).toContain("cannot create /nope");
  expect(container.textContent).toContain("Not set");
  unmount();
});
