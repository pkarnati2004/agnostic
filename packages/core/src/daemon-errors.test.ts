import { describe, expect, it } from "vitest";
import { apiError, isAbortError, unreachable } from "./daemon-errors.js";

function answer(body: string, status = 400): Response {
  return new Response(body, { status });
}

describe("apiError", () => {
  it("maps a body with a code and a message", async () => {
    const error = await apiError(
      answer(JSON.stringify({ error: { code: "bad", message: "no", hint: "try" } }), 409),
    );
    expect(error).toMatchObject({ code: "bad", message: "no", hint: "try", status: 409 });
  });

  it("leaves hint undefined, never null, when the body has none", async () => {
    const error = await apiError(answer(JSON.stringify({ error: { code: "bad", message: "no" } })));
    expect(error.hint).toBeUndefined();
    expect(error.hint).not.toBeNull();
  });

  it("drops a hint that is not a string", async () => {
    const body = { error: { code: "bad", message: "no", hint: null } };
    expect((await apiError(answer(JSON.stringify(body)))).hint).toBeUndefined();
  });

  it.each([
    ["an empty code", JSON.stringify({ error: { code: "", message: "no" } })],
    ["a missing message", JSON.stringify({ error: { code: "bad" } })],
    ["a missing error object", JSON.stringify({ code: "bad", message: "no" })],
    ["a JSON array", JSON.stringify([{ error: { code: "bad", message: "no" } }])],
    ["a JSON null", "null"],
    ["a body that is not JSON", "<html>502</html>"],
    ["an empty body", ""],
  ])("falls back to daemon-response-invalid for %s", async (_name, body) => {
    const error = await apiError(answer(body, 502));
    expect(error).toMatchObject({
      code: "daemon-response-invalid",
      message: "the agn daemon answered 502",
      hint: "Check ~/.agnostic/logs/agnd.log.",
      status: 502,
    });
  });
});

describe("unreachable", () => {
  it("says the page for an empty base", () => {
    expect(unreachable("", null).message).toBe("the agn daemon is not answering on this page");
  });

  it("names an absolute base", () => {
    expect(unreachable("http://127.0.0.1:7431", null).message).toBe(
      "the agn daemon is not answering on http://127.0.0.1:7431",
    );
  });
});

describe("isAbortError", () => {
  it("is true only for an Error named AbortError", () => {
    expect(isAbortError(new DOMException("x", "AbortError"))).toBe(true);
    expect(isAbortError(new TypeError("x"))).toBe(false);
    expect(isAbortError({ name: "AbortError" })).toBe(false);
    expect(isAbortError(null)).toBe(false);
  });
});
