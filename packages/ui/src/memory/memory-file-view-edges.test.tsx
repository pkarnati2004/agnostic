// @vitest-environment happy-dom

import type { MemoryFileResponse } from "@agnostic/core";
import { DaemonApiError } from "@agnostic/core/browser";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { click, find, render } from "../test/render";
import { stubClient } from "../test/workspace-fixture";
import { MemoryFileView } from "./memory-file-view";
import { fileAnswer, ROOT } from "./memory-fixture";

const settle = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

function draw(memoryFile: (path: string) => Promise<MemoryFileResponse>, path = "inbox/a.md") {
  const client = stubClient({ memoryFile: vi.fn(memoryFile) });
  return render(<MemoryFileView client={client} root={ROOT} path={path} />);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("MemoryFileView edges", () => {
  it("draws markup in a file as text and creates no element from it", async () => {
    const text = '<script>alert(1)</script>\n<img src=x onerror="alert(2)">\n<b>bold</b>';
    const { container, unmount } = draw((path) => Promise.resolve(fileAnswer(path, text)));
    await settle();
    expect((find(container, "[data-file]") as HTMLTextAreaElement).value).toBe(text);
    expect(container.querySelector("script, img, b")).toBeNull();
    unmount();
  });

  it("draws a file too large to show with the daemon's message and hint", async () => {
    const hint = "Open the file in your editor.";
    const { container, unmount } = draw(() =>
      Promise.reject(
        new DaemonApiError("inbox/a.md is larger than the read limit", {
          code: "memory-file-too-large",
          status: 413,
          hint,
        }),
      ),
    );
    await settle();
    expect(container.textContent).toContain("inbox/a.md is larger than the read limit");
    expect(container.textContent).toContain(hint);
    expect(container.querySelector("[data-file]")).toBeNull();
    unmount();
  });

  it("draws nothing of a file before the read answers", () => {
    const { container, unmount } = draw(() => new Promise<MemoryFileResponse>(() => undefined));
    expect(container.querySelector("[data-file]")).toBeNull();
    expect(find(container, "h3").textContent).toBe("inbox/a.md");
    unmount();
  });

  it("copies the full path, the root joined to the relative path", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const { container, unmount } = draw(
      (path) => Promise.resolve(fileAnswer(path)),
      "inbox/sub/b.md",
    );
    await settle();
    click(find(container, '[aria-label="Copy the full path"]'));
    expect(writeText).toHaveBeenCalledWith(`${ROOT}/inbox/sub/b.md`);
    unmount();
  });
});
