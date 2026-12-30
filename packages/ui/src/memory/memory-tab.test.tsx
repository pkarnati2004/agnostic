// @vitest-environment happy-dom

import type { MemoryFilesResponse } from "@agnostic/core";
import { DaemonApiError, type DaemonClient } from "@agnostic/core/browser";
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

function draw(memoryFiles: () => Promise<MemoryFilesResponse>, onSettings = vi.fn()) {
  const memoryFile = vi.fn((path: string) => Promise.resolve(fileAnswer(path)));
  // Every method is a spy, so a test can say which calls the tab made and that it made no other.
  const stub = stubClient({ memoryFiles, memoryFile });
  const client = Object.fromEntries(
    Object.entries(stub).map(([name, method]) => [name, vi.fn(method)]),
  ) as unknown as DaemonClient;
  const rendered = render(<MemoryTab client={client} now={NOW} onSettings={onSettings} />);
  return { ...rendered, client, memoryFile, onSettings };
}

const notSet = () =>
  Promise.reject(
    new DaemonApiError("no memory folder is set", { code: "memory-not-set", status: 409 }),
  );

const button = (container: HTMLElement, label: string) => {
  const found = [...container.querySelectorAll("button")].find(
    (element) => element.textContent === label,
  );
  if (found === undefined) {
    throw new Error(`no button "${label}"`);
  }
  return found;
};

describe("MemoryTab", () => {
  it("draws the groups with counts and opens the first inbox file", async () => {
    const { container, memoryFile, unmount } = draw(() => Promise.resolve(SIX));
    await settle();
    const groups = [...container.querySelectorAll("[data-group]")];
    expect(groups.map((group) => group.getAttribute("data-group"))).toEqual([
      "inbox",
      "projects",
      "bots",
      "skills",
      "root",
    ]);
    const counts = groups.map((group) => group.querySelector("[data-count]")?.textContent);
    expect(counts).toEqual(["2", "1", "1", "1", "1"]);
    expect(find(container, '[aria-current="true"]').getAttribute("data-path")).toBe("inbox/a.md");
    expect(memoryFile).toHaveBeenCalledTimes(1);
    expect(memoryFile).toHaveBeenCalledWith("inbox/a.md");
    expect(container.textContent).toContain("1h 30m");
    expect(container.textContent).toContain(ROOT);
    unmount();
  });

  it("reads another file once when it is clicked", async () => {
    const { container, memoryFile, unmount } = draw(() => Promise.resolve(SIX));
    await settle();
    click(find(container, '[data-path="projects/petal.md"]'));
    await settle();
    expect(memoryFile).toHaveBeenCalledTimes(2);
    expect(memoryFile).toHaveBeenLastCalledWith("projects/petal.md");
    expect(find(container, "[data-file]").getAttribute("data-file")).toBe("projects/petal.md");
    unmount();
  });

  it("re-reads the list and the open file on Refresh", async () => {
    const { container, client, memoryFile, unmount } = draw(() => Promise.resolve(SIX));
    await settle();
    click(button(container, "Refresh"));
    await settle();
    expect(client.memoryFiles).toHaveBeenCalledTimes(2);
    expect(memoryFile).toHaveBeenCalledTimes(2);
    expect(memoryFile).toHaveBeenLastCalledWith("inbox/a.md");
    unmount();
  });

  it("offers Settings at Memory when no folder is set", async () => {
    const { container, onSettings, unmount } = draw(notSet);
    await settle();
    expect(container.textContent).toContain("No memory folder yet");
    expect(container.textContent).not.toContain("Refresh");
    click(button(container, "Open Settings"));
    expect(onSettings).toHaveBeenCalledWith("memory");
    unmount();
  });

  it("says where agents write when the folder has no Markdown files", async () => {
    const { container, memoryFile, unmount } = draw(() =>
      Promise.resolve({ root: ROOT, files: [] }),
    );
    await settle();
    expect(container.textContent).toContain("No Markdown files yet. Agents write to inbox/.");
    expect(memoryFile).not.toHaveBeenCalled();
    unmount();
  });

  it("opens the first file when the inbox is empty", async () => {
    const files = SIX.files.filter((file) => file.folder !== "inbox");
    const { memoryFile, unmount } = draw(() => Promise.resolve({ root: ROOT, files }));
    await settle();
    expect(memoryFile).toHaveBeenCalledWith("projects/petal.md");
    unmount();
  });

  it("keeps the list and names the error when a refresh fails", async () => {
    const reads = [
      () => Promise.resolve(SIX),
      () =>
        Promise.reject(
          new DaemonApiError("daemon unreachable", { code: "daemon-unreachable", status: null }),
        ),
    ];
    const { container, unmount } = draw(() =>
      (reads.shift() as () => Promise<MemoryFilesResponse>)(),
    );
    await settle();
    const text = (find(container, "[data-file]") as HTMLTextAreaElement).value;
    click(button(container, "Refresh"));
    await settle();
    expect(container.textContent).toContain("daemon unreachable");
    expect(container.querySelectorAll("[data-path]")).toHaveLength(6);
    expect((find(container, "[data-file]") as HTMLTextAreaElement).value).toBe(text);
    unmount();
  });

  it("writes nothing until Save or Move is used and has no Delete button", async () => {
    const { container, client, unmount } = draw(() => Promise.resolve(SIX));
    await settle();
    click(find(container, '[data-path="README.md"]'));
    click(button(container, "Refresh"));
    await settle();
    expect(container.querySelector("textarea")).not.toBeNull();
    expect(container.textContent).not.toContain("Delete");
    const called = Object.entries(client).filter(
      ([, method]) => vi.isMockFunction(method) && method.mock.calls.length > 0,
    );
    expect(called.map(([name]) => name).sort()).toEqual(["memoryFile", "memoryFiles"]);
    unmount();
  });
});
