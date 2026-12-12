import type { CoreError } from "@agnostic/core/browser";
import { HintText } from "../hint-text";
import { NoticeLine } from "./notice-line";

/**
 * A failed call in the daemon's own words: what happened, then the command its hint names. The
 * notices that build their own sentence from a stored record draw themselves; this is for the
 * failures whose whole text is the error. A refusal the page found itself reads the same way.
 */
export function FailureNotice({ error, className }: { error: CoreError; className?: string }) {
  return (
    <NoticeLine tone="error" className={className}>
      {error.message}
      {error.hint !== undefined && (
        <span className="mt-0.5 block text-muted-foreground">
          <HintText hint={error.hint} />
        </span>
      )}
    </NoticeLine>
  );
}
