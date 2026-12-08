import type { ApiErrorBody } from "./daemon-api.js";
import { DaemonApiError } from "./error.js";

const START_HINT = "Run `agn daemon start`.";

/** The daemon's own error body, or a stand-in when it answered something this client cannot read. */
export async function apiError(response: Response): Promise<DaemonApiError> {
  const body = errorBody(await response.json().catch(() => null));
  if (body === null) {
    return new DaemonApiError(`the agn daemon answered ${response.status}`, {
      code: "daemon-response-invalid",
      hint: "Check ~/.agnostic/logs/agnd.log.",
      status: response.status,
    });
  }
  const { code, message, hint } = body.error;
  return new DaemonApiError(message, {
    code,
    status: response.status,
    ...(hint === undefined ? {} : { hint }),
  });
}

/** Nothing answered at all: there is no status, and the next step is starting the daemon. */
export function unreachable(base: string, cause: unknown): DaemonApiError {
  return new DaemonApiError(
    `the agn daemon is not answering on ${base === "" ? "this page" : base}`,
    { code: "daemon-unreachable", hint: START_HINT, status: null, cause },
  );
}

/** An aborted fetch is the caller's own doing, never something to wrap or to show. */
export function isAbortError(cause: unknown): boolean {
  return cause instanceof Error && cause.name === "AbortError";
}

// Read by hand, not with a schema, so the page bundle carries no zod. A same-version daemon
// built the body from `ApiErrorBody`, so this checks only its shape.
function errorBody(value: unknown): ApiErrorBody | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const error = (value as { error?: unknown }).error;
  if (typeof error !== "object" || error === null) {
    return null;
  }
  const { code, message, hint } = error as { code?: unknown; message?: unknown; hint?: unknown };
  if (typeof code !== "string" || code === "" || typeof message !== "string") {
    return null;
  }
  return { error: { code, message, ...(typeof hint === "string" ? { hint } : {}) } };
}
