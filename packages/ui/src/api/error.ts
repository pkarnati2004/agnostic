import { DaemonApiError } from "@agnostic/core/browser";

/** Anything thrown out of a client call, as the notice and the dialogs read it. */
export function asDaemonApiError(cause: unknown): DaemonApiError {
  if (cause instanceof DaemonApiError) {
    return cause;
  }
  return new DaemonApiError(cause instanceof Error ? cause.message : "the workspace hit an error", {
    code: "workspace-failed",
    status: null,
    cause,
  });
}
