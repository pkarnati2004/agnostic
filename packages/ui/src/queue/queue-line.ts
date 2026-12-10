import type { QueueRow } from "@agnostic/core";
import type { RowLine } from "../sidebar/row-lines";

/**
 * What a "Needs you" row says under its title. A question has nothing to add: the halo says it
 * waits. A blocked run names the tools it was refused, as `run.json` lists them; a run.json agn
 * could not read lists none, and the row still says why it is there. A finished run says its
 * result is ready, or nothing when it left no result.md; a failed one says so.
 */
export function queueSecondLine(row: QueueRow): RowLine | null {
  switch (row.kind) {
    case "question":
      return null;
    case "blocked":
      return {
        text: row.needed.length === 0 ? "needs a refused tool" : `needs ${row.needed.join(", ")}`,
        mono: false,
        tone: "muted",
      };
    case "result":
      if (row.task.status === "failed") {
        return { text: "run failed", mono: false, tone: "failed" };
      }
      // A run that finished with no result.md has nothing to point at, as the CLI's `-` says.
      return row.hasResult ? { text: "result ready", mono: false, tone: "muted" } : null;
  }
}
