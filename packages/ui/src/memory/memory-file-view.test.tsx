// @vitest-environment happy-dom

import type { MemoryFileResponse } from "@agnostic/core";
import { DaemonApiError } from "@agnostic/core/browser";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { find, render } from "../test/render";
import { stubClient } from "../test/workspace-fixture";
import { MemoryFileView } from "./memory-file-view";
import { fileAnswer, ROOT } from "./memory-fixture";

const settle = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

function draw(memoryFile: (path: string) => Promise<MemoryFileResponse>, path = "inbox/a.md") {
  const read = vi.fn(memoryFile);
  const client = stubClient({ memoryFile: read });
  const rendered = render(<MemoryFileView client={client} root={ROOT} path={path} />);
  return { ...rendered, client, read };
}

describe("MemoryFileView", () => {
  it("draws the file's text as it reads, pre-wrapped, under its relative path", async () => {
    const text = "# Notes\n\n  - one\n  - two\n";
    const { container, read, unmount } = draw((path) => Promise.resolve(fileAnswer(path, text)));
    await settle();
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith("inbox/a.md");
    const body = find(container, "[data-file]");
    expect(body.textContent).toBe(text);
    expect(body.className).toContain("whitespace-pre-wrap");
    expect(find(container, "h3").textContent).toBe("inbox/a.md");
    expect(find(container, '[aria-label="Copy the full path"]')).toBeTruthy();
    unmount();
  });

  it("draws a file gone since the list was read with the daemon's message and hint", async () => {
    const hint = "Refresh the file list; the file may have moved or been deleted.";
    const { container, unmount } = draw(() =>
      Promise.reject(
        new DaemonApiError("no memory file inbox/a.md", {
          code: "memory-file-not-found",
          status: 404,
          hint,
        }),
      ),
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
    expect(find(rendered.container, "[data-file]").textContent).toBe("second");
    rendered.unmount();
  });
});
