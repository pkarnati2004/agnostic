// @vitest-environment happy-dom

import type { MemoryFileResponse } from "@agnostic/core";
import { DaemonApiError } from "@agnostic/core/browser";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { click, find, render } from "../test/render";
import { setValue, stubClient } from "../test/workspace-fixture";
import { MemoryFileView } from "./memory-file-view";
import { fileAnswer, ROOT } from "./memory-fixture";

const settle = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

const btn = (container: HTMLElement, label: string) =>
  [...container.querySelectorAll("button")].find((el) => el.textContent === label) as
    | HTMLButtonElement
    | undefined;

describe("MemoryFileView", () => {
  it("draws the file's text in a textarea under its path, and saves edits with modifiedAt", async () => {
    const text = "# Notes\n\n  - one\n  - two\n";
    const read = vi.fn((path: string) => Promise.resolve(fileAnswer(path, text)));
    const write = vi.fn(async (body: { path: string; text: string; modifiedAt: string }) => ({
      file: {
        path: body.path,
        folder: "inbox" as const,
        size: body.text.length,
        modifiedAt: "2026-12-10T10:00:00.000Z",
      },
    }));
    const onSaved = vi.fn();
    const client = stubClient({ memoryFile: read, writeMemoryFile: write });
    const { container, unmount } = render(
      <MemoryFileView client={client} root={ROOT} path="inbox/a.md" onSaved={onSaved} />,
    );
    await settle();
    expect(read).toHaveBeenCalledTimes(1);
    const editor = find(container, "[data-file]") as HTMLTextAreaElement;
    expect(editor.value).toBe(text);
    expect(btn(container, "Save")?.disabled).toBe(true);
    expect(container.textContent).not.toContain("Delete");

    act(() => setValue(editor, "# Edited\n"));
    expect(btn(container, "Save")?.disabled).toBe(false);
    click(btn(container, "Save") as HTMLButtonElement);
    await settle();
    expect(write).toHaveBeenCalledWith({
      path: "inbox/a.md",
      text: "# Edited\n",
      modifiedAt: fileAnswer("inbox/a.md").modifiedAt,
    });
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(btn(container, "Save")?.disabled).toBe(true);
    unmount();
  });

  it("keeps the draft on 409 memory-file-changed and on list Refresh while dirty", async () => {
    const read = vi.fn((path: string) => Promise.resolve(fileAnswer(path, "original")));
    const write = vi.fn(() =>
      Promise.reject(
        new DaemonApiError("inbox/a.md changed on disk", {
          code: "memory-file-changed",
          status: 409,
          hint: "Refresh or revert.",
        }),
      ),
    );
    const client = stubClient({ memoryFile: read, writeMemoryFile: write });
    const rendered = render(
      <MemoryFileView client={client} root={ROOT} path="inbox/a.md" reload={1} />,
    );
    await settle();
    const editor = find(rendered.container, "[data-file]") as HTMLTextAreaElement;
    act(() => setValue(editor, "draft text"));

    // Refresh while dirty keeps the draft and shows the reminder.
    rendered.update(<MemoryFileView client={client} root={ROOT} path="inbox/a.md" reload={2} />);
    await settle();
    expect(editor.value).toBe("draft text");
    expect(rendered.container.textContent).toContain(
      "The list was refreshed. Save or revert to read the file again.",
    );

    // Save conflict draws the notice and keeps the draft.
    click(btn(rendered.container, "Save") as HTMLButtonElement);
    await settle();
    expect(rendered.container.textContent).toContain("inbox/a.md changed on disk");
    expect(editor.value).toBe("draft text");

    // Revert restores the loaded text.
    click(btn(rendered.container, "Revert") as HTMLButtonElement);
    expect(editor.value).toBe("original");
    rendered.unmount();
  });

  it("moves a file to another folder via Move to select", async () => {
    const move = vi.fn(async (body: { from: string; to: string }) => ({
      file: {
        path: body.to,
        folder: "projects" as const,
        size: 10,
        modifiedAt: "2026-12-10T10:00:00.000Z",
      },
    }));
    const onMoved = vi.fn();
    const client = stubClient({
      memoryFile: (path) => Promise.resolve(fileAnswer(path, "hello")),
      moveMemoryFile: move,
    });
    const { container, unmount } = render(
      <MemoryFileView client={client} root={ROOT} path="inbox/a.md" onMoved={onMoved} />,
    );
    await settle();
    const select = find(container, 'select[aria-label="Move to"]') as HTMLSelectElement;
    act(() => {
      select.value = "projects";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await settle();
    expect(move).toHaveBeenCalledWith({ from: "inbox/a.md", to: "projects/a.md" });
    expect(onMoved).toHaveBeenCalledWith("projects/a.md");
    unmount();
  });

  it("draws a file gone since the list was read with the daemon's message and hint", async () => {
    const hint = "Refresh the file list; the file may have moved or been deleted.";
    const client = stubClient({
      memoryFile: () =>
        Promise.reject(
          new DaemonApiError("no memory file inbox/a.md", {
            code: "memory-file-not-found",
            status: 404,
            hint,
          }),
        ),
    });
    const { container, unmount } = render(
      <MemoryFileView client={client} root={ROOT} path="inbox/a.md" />,
    );
    await settle();
    expect(container.textContent).toContain("no memory file inbox/a.md");
    expect(container.textContent).toContain(hint);
    expect(container.querySelector("[data-file]")).toBeNull();
    unmount();
  });

  it("drops an answer for a path no longer shown", async () => {
    let answer: (value: MemoryFileResponse) => void = () => undefined;
    const first = new Promise<MemoryFileResponse>((resolve) => {
      answer = resolve;
    });
    const reads = [() => first, (path: string) => Promise.resolve(fileAnswer(path, "second"))];
    const read = vi.fn((path: string) =>
      (reads.shift() as (p: string) => Promise<MemoryFileResponse>)(path),
    );
    const client = stubClient({ memoryFile: read });
    const rendered = render(<MemoryFileView client={client} root={ROOT} path="inbox/a.md" />);
    rendered.update(<MemoryFileView client={client} root={ROOT} path="README.md" />);
    await settle();
    answer(fileAnswer("inbox/a.md", "first"));
    await settle();
    expect((find(rendered.container, "[data-file]") as HTMLTextAreaElement).value).toBe("second");
    rendered.unmount();
  });
});
