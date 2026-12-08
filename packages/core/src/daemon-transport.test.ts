import { describe, expect, it } from "vitest";
import { createTransport } from "./daemon-transport.js";
import { DaemonApiError } from "./error.js";

type Call = { url: string; init: RequestInit };

function recording(): { calls: Call[]; fetch: typeof fetch } {
  const calls: Call[] = [];
  return {
    calls,
    fetch: (input, init) => {
      calls.push({ url: String(input), init: init ?? {} });
      return Promise.resolve(Response.json({ ok: true }));
    },
  };
}

describe("createTransport", () => {
  it("builds a relative URL when no baseUrl is given", async () => {
    const stub = recording();
    const transport = createTransport({ token: "tok", fetch: stub.fetch });
    await transport.json("GET", "/repos");
    expect(stub.calls[0]?.url).toBe("/repos");
    expect(transport.base).toBe("");
  });

  it("joins an absolute baseUrl with and without a trailing slash", async () => {
    for (const baseUrl of ["http://127.0.0.1:7431", "http://127.0.0.1:7431/"]) {
      const stub = recording();
      await createTransport({ baseUrl, token: "tok", fetch: stub.fetch }).json("GET", "/tasks");
      expect(stub.calls[0]?.url).toBe("http://127.0.0.1:7431/tasks");
    }
  });

  it("sends the bearer header exactly once, with the token it was given", async () => {
    const stub = recording();
    const transport = createTransport({ token: "secret", fetch: stub.fetch });
    await transport.json("POST", "/x", { a: 1 });
    const headers = new Headers(stub.calls[0]?.init.headers);
    expect(headers.get("authorization")).toBe("Bearer secret");
    expect(headers.get("content-type")).toBe("application/json");
    expect([...headers.keys()].filter((name) => name === "authorization")).toHaveLength(1);
    expect(transport.headers).toEqual({ authorization: "Bearer secret" });
  });

  it("sends no content-type and no body on a call without one", async () => {
    const stub = recording();
    await createTransport({ token: "tok", fetch: stub.fetch }).json("GET", "/x");
    const init = stub.calls[0]?.init;
    expect(new Headers(init?.headers).has("content-type")).toBe(false);
    expect(init).not.toHaveProperty("body");
    expect(init).not.toHaveProperty("signal");
  });

  it("forwards the signal to fetch", async () => {
    const stub = recording();
    const { signal } = new AbortController();
    await createTransport({ token: "tok", fetch: stub.fetch }).json("GET", "/x", undefined, signal);
    expect(stub.calls[0]?.init.signal).toBe(signal);
  });

  it("rethrows an AbortError as the same object", async () => {
    const abort = new DOMException("aborted", "AbortError");
    const transport = createTransport({ token: "tok", fetch: () => Promise.reject(abort) });
    const failure = await transport.json("GET", "/x").catch((cause: unknown) => cause);
    expect(failure).toBe(abort);
  });

  it("maps any other network error to daemon-unreachable, keeping the cause", async () => {
    const cause = new TypeError("Failed to fetch");
    const transport = createTransport({ token: "tok", fetch: () => Promise.reject(cause) });
    const failure = await transport.json("GET", "/x").catch((thrown: unknown) => thrown);
    expect(failure).toBeInstanceOf(DaemonApiError);
    expect(failure).toMatchObject({ code: "daemon-unreachable", status: null, cause });
  });
});
