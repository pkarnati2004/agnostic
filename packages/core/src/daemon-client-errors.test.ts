// What a caller sees when a call fails: the daemon's body, a body not ours, no daemon, an abort.
import { describe, expect, it } from "vitest";
import { createDaemonClient, type DaemonClient } from "./daemon-client.js";
import { DaemonApiError } from "./error.js";

/** A daemon that answers every call the same way: the refusal matters here, not the path. */
function answering(answer: () => Response): DaemonClient {
  return createDaemonClient({ token: "tok", fetch: () => Promise.resolve(answer()) });
}

function refusal(body: unknown, status: number): () => Response {
  return () => Response.json(body, { status });
}

describe("the client's errors", () => {
  it("turns the daemon's error body into a DaemonApiError", async () => {
    const client = answering(
      refusal(
        {
          error: { code: "session-not-running", message: "nothing is running", hint: "Resume it." },
        },
        409,
      ),
    );
    const failure = await client.stopTask("t1").catch((cause: unknown) => cause);
    expect(failure).toBeInstanceOf(DaemonApiError);
    expect(failure).toMatchObject({
      code: "session-not-running",
      message: "nothing is running",
      hint: "Resume it.",
      status: 409,
    });
  });

  it("maps a refused open to the daemon's own message and hint", async () => {
    const client = answering(
      refusal(
        {
          error: {
            code: "editor-failed",
            message: "zed did not start",
            hint: "Run `agn open t1`.",
          },
        },
        409,
      ),
    );
    const failure = await client.openTask("t1", {}).catch((cause: unknown) => cause);
    expect(failure).toBeInstanceOf(DaemonApiError);
    expect(failure).toMatchObject({
      code: "editor-failed",
      status: 409,
      hint: "Run `agn open t1`.",
    });
  });

  it("turns a refused run into a DaemonApiError", async () => {
    const client = answering(
      refusal(
        {
          error: { code: "folder-busy", message: "that folder is in use", hint: "Stop it first." },
        },
        409,
      ),
    );
    const failure = await client
      .runTask("r1", { prompt: "add a retry budget" })
      .catch((cause: unknown) => cause);
    expect(failure).toMatchObject({ code: "folder-busy", hint: "Stop it first.", status: 409 });
  });

  it("leaves the hint undefined when the body has none", async () => {
    const client = answering(
      refusal(
        { error: { code: "usage-scan-failed", message: "a transcript could not be read" } },
        500,
      ),
    );
    const failure = await client.usage().catch((cause: unknown) => cause);
    expect(failure).toBeInstanceOf(DaemonApiError);
    expect(failure).toMatchObject({ code: "usage-scan-failed", status: 500 });
    expect((failure as DaemonApiError).hint).toBeUndefined();
  });

  it("turns a 401 body into an unauthorized DaemonApiError", async () => {
    const client = answering(
      refusal({ error: { code: "unauthorized", message: "missing or bad token" } }, 401),
    );
    const failure = await client.listRepos({ all: true }).catch((cause: unknown) => cause);
    expect(failure).toMatchObject({ code: "unauthorized", status: 401 });
  });

  it("turns a 403 body into an origin-forbidden DaemonApiError", async () => {
    const client = answering(
      refusal(
        { error: { code: "origin-forbidden", message: "that origin is not this daemon" } },
        403,
      ),
    );
    const failure = await client.listAllTasks().catch((cause: unknown) => cause);
    expect(failure).toMatchObject({ code: "origin-forbidden", status: 403 });
  });

  it("reports a body that is not the daemon's error shape", async () => {
    const client = answering(() => new Response("<html>bad gateway</html>", { status: 500 }));
    const failure = await client.listAllTasks().catch((cause: unknown) => cause);
    expect(failure).toMatchObject({ code: "daemon-response-invalid", status: 500 });
  });

  it("reports an error body with an empty code as not the daemon's", async () => {
    const client = answering(refusal({ error: { code: "", message: "x" } }, 500));
    const failure = await client.health().catch((cause: unknown) => cause);
    expect(failure).toMatchObject({ code: "daemon-response-invalid", status: 500 });
  });

  it("carries the daemon's refusal of a pick and of a repo close through unchanged", async () => {
    const pick = answering(
      refusal({ error: { code: "compare-not-found", message: 'no compare matches "cmp9"' } }, 404),
    );
    expect(
      await pick.pickCompare("cmp9", { taskId: "t1" }).catch((cause: unknown) => cause),
    ).toMatchObject({ code: "compare-not-found", status: 404 });
    const busy = {
      error: {
        code: "repo-busy",
        message: "repo petal has a task",
        hint: "Run `agn stop t1` first.",
      },
    };
    for (const call of [
      (c: DaemonClient) => c.closeRepo("r1"),
      (c: DaemonClient) => c.removeRepo("r1"),
    ]) {
      const failure = await call(answering(refusal(busy, 409))).catch((cause: unknown) => cause);
      expect(failure).toMatchObject({
        code: "repo-busy",
        status: 409,
        hint: "Run `agn stop t1` first.",
      });
    }
  });

  it("reports a daemon that is not answering on the page's own origin", async () => {
    const client = createDaemonClient({
      token: "tok",
      fetch: () => Promise.reject(new TypeError("Failed to fetch")),
    });
    const failure = await client.listRepos().catch((cause: unknown) => cause);
    expect(failure).toMatchObject({ code: "daemon-unreachable", status: null });
    expect((failure as DaemonApiError).message).toBe(
      "the agn daemon is not answering on this page",
    );
    expect((failure as DaemonApiError).hint).toBe("Run `agn daemon start`.");
  });

  it("names the base it tried when one was given", async () => {
    const client = createDaemonClient({
      baseUrl: "http://127.0.0.1:1/",
      token: "tok",
      fetch: () => Promise.reject(new TypeError("fetch failed")),
    });
    const failure = await client.health().catch((cause: unknown) => cause);
    expect((failure as DaemonApiError).message).toBe(
      "the agn daemon is not answering on http://127.0.0.1:1",
    );
  });

  it("passes an aborted fetch back as it was thrown", async () => {
    const abort = new DOMException("aborted", "AbortError");
    const client = createDaemonClient({ token: "tok", fetch: () => Promise.reject(abort) });
    const failure = await client
      .recommend({ repoId: "r1", prompt: "x" }, new AbortController().signal)
      .catch((cause: unknown) => cause);
    expect(failure).toBe(abort);
  });
});
