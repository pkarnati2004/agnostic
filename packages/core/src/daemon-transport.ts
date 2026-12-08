import { apiError, isAbortError, unreachable } from "./daemon-errors.js";

export type Json = <T>(
  method: string,
  path: string,
  body?: unknown,
  signal?: AbortSignal,
) => Promise<T>;

/**
 * The one place a request to the daemon is built: its base, its bearer header, its error mapping.
 * `baseUrl` defaults to `""`, the caller's own origin, which is what the page wants.
 */
export function createTransport(opts: { baseUrl?: string; token: string; fetch?: typeof fetch }): {
  json: Json;
  base: string;
  headers: Record<string, string>;
  fetch: typeof fetch;
} {
  const doFetch = opts.fetch ?? fetch;
  const base = (opts.baseUrl ?? "").replace(/\/$/, "");
  const headers = { authorization: `Bearer ${opts.token}` };

  const send = async (
    method: string,
    path: string,
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<Response> => {
    const init: RequestInit = {
      method,
      headers: body === undefined ? headers : { ...headers, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      ...(signal === undefined ? {} : { signal }),
    };
    let response: Response;
    try {
      response = await doFetch(`${base}${path}`, init);
    } catch (cause) {
      // The caller that aborted is the one that has to see it, unchanged.
      throw isAbortError(cause) ? cause : unreachable(base, cause);
    }
    if (!response.ok) {
      throw await apiError(response);
    }
    return response;
  };

  // Responses are built from the same core types this client returns, by a daemon of the same
  // version on loopback, so they are parsed once - at the daemon - and trusted here.
  const json: Json = async <T>(
    method: string,
    path: string,
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<T> => (await send(method, path, body, signal)).json() as Promise<T>;

  return { json, base, headers, fetch: doFetch };
}
