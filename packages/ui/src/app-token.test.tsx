// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./app";
import { TOKEN_KEY } from "./auth/token";
import type { AppearanceRoot } from "./styles/appearance-root";
import { render } from "./test/render";

const root: AppearanceRoot = {
  apply: () => undefined,
  applyTerminal: () => undefined,
  dispose: () => undefined,
};

let seen: Headers[];

beforeEach(() => {
  seen = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((_input: unknown, init?: RequestInit) => {
      seen.push(new Headers(init?.headers));
      return new Promise<Response>(() => undefined);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("App", () => {
  it("sends the stored token as a bearer header on its first request", () => {
    localStorage.setItem(TOKEN_KEY, "page-token");
    const page = render(<App root={root} />);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((headers) => headers.get("authorization") === "Bearer page-token")).toBe(
      true,
    );
    page.unmount();
  });

  it("makes no request without a token", () => {
    const page = render(<App root={root} />);
    expect(seen).toEqual([]);
    expect(page.container.textContent).toContain("agn ui");
    page.unmount();
  });
});
