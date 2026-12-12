// @vitest-environment happy-dom

import type { MemoryFileResponse, MemoryFilesResponse } from "@agnostic/core";
import { DaemonApiError } from "@agnostic/core/browser";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { click, find, render } from "../test/render";
import { stubClient } from "../test/workspace-fixture";
import { fileAnswer, ROOT, SIX } from "./memory-fixture";
import { MemoryTab } from "./memory-tab";

const NOW = Date.parse("2026-12-10T09:30:00.000Z");

const settle = () =>
  act(async () => {
    for (let i = 0; i < 4; i += 1) {
      await Promise.resolve();
    }
  });

function draw(
  memoryFiles: () => Promise<MemoryFilesResponse>,
  memoryFile: (path: string) => Promise<MemoryFileResponse> = (path) =>
    Promise.resolve(fileAnswer(path)),
) {
  const files = vi.fn(memoryFiles);
  const file = vi.fn(memoryFile);
  const client = stubClient({ memoryFiles: files, memoryFile: file });
  const rendered = render(<MemoryTab client={client} now={NOW} onSettings={vi.fn()} />);
  return { ...rendered, files, file };
}

const refreshButton = (container: HTMLElement) => {
  const found = [...container.querySelectorAll("button")].find(
    (element) => element.textContent === "Refresh",
  );
  if (found === undefined) {
    throw new Error("no Refresh button");
  }
  return found;
};

describe("MemoryTab edges", () => {
  it("falls back to the first inbox file when the picked file vanishes after Refresh", async () => {
    const without = { root: ROOT, files: SIX.files.filter((f) => f.path !== "projects/petal.md") };
    const answers = [SIX, without];
    const { container, file, unmount } = draw(() => Promise.resolve(answers.shift() ?? without));
    await settle();
    click(find(container, '[data-path="projects/petal.md"]'));
    await settle();
    expect(file).toHaveBeenLastCalledWith("projects/petal.md");
    click(refreshButton(container));
    await settle();
    expect(container.querySelector('[data-path="projects/petal.md"]')).toBeNull();
    expect(find(container, '[aria-current="true"]').getAttribute("data-path")).toBe("inbox/a.md");
    expect(file).toHaveBeenLastCalledWith("inbox/a.md");
    unmount();
  });

  it("keeps the picked file open across Refresh when the list still has it", async () => {
    const { container, file, unmount } = draw(() => Promise.resolve(SIX));
    await settle();
    click(find(container, '[data-path="bots/daily.md"]'));
    await settle();
    click(refreshButton(container));
    await settle();
    expect(find(container, '[aria-current="true"]').getAttribute("data-path")).toBe(
      "bots/daily.md",
    );
    expect(file).toHaveBeenLastCalledWith("bots/daily.md");
    unmount();
  });

  it("draws a list read error with the daemon's message and hint, and no list", async () => {
    const { container, file, unmount } = draw(() =>
      Promise.reject(
        new DaemonApiError("could not read the memory folder", {
          code: "memory-unreadable",
          status: 500,
          hint: "Check the folder's permissions.",
        }),
      ),
    );
    await settle();
    expect(container.textContent).toContain("could not read the memory folder");
    expect(container.textContent).toContain("Check the folder's permissions.");
    expect(container.textContent).not.toContain("No memory folder yet");
    expect(container.querySelector("[data-path]")).toBeNull();
    expect(file).not.toHaveBeenCalled();
    unmount();
  });

  it("draws no text from the previous file while the next one is being read", async () => {
    let answer: (value: MemoryFileResponse) => void = () => undefined;
    const pending = new Promise<MemoryFileResponse>((resolve) => {
      answer = resolve;
    });
    const { container, unmount } = draw(
      () => Promise.resolve(SIX),
      (path) => (path === "inbox/a.md" ? Promise.resolve(fileAnswer(path, "FIRST TEXT")) : pending),
    );
    await settle();
    expect(container.textContent).toContain("FIRST TEXT");
    click(find(container, '[data-path="projects/petal.md"]'));
    await settle();
    expect(container.textContent).not.toContain("FIRST TEXT");
    expect(container.querySelector("[data-file]")).toBeNull();
    answer(fileAnswer("projects/petal.md", "SECOND TEXT"));
    await settle();
    expect(find(container, "[data-file]").textContent).toBe("SECOND TEXT");
    unmount();
  });
});
