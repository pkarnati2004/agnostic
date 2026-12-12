import type { QueueRow } from "@agnostic/core";
import { type Column, renderTable } from "./table.js";

const COLUMNS: Column<QueueRow>[] = [
  { header: "id", value: (row) => row.task.id },
  { header: "kind", value: (row) => row.kind },
  { header: "bot", value: (row) => row.task.bot ?? "-" },
  { header: "title", value: (row) => row.task.title },
  { header: "detail", value: queueDetail },
];

/** `agn queue`: one line per row, in the order the daemon sent them (oldest first). */
export function queueTable(rows: QueueRow[]): string[] {
  return rows.length === 0 ? ["nothing needs you"] : renderTable(rows, COLUMNS);
}

/** What the row is waiting on: the refused tools, or how the run ended. */
export function queueDetail(row: QueueRow): string {
  switch (row.kind) {
    case "question":
      return "-";
    case "blocked":
      // A run.json the daemon could not read lists no tools; the row still stands.
      return row.needed.length === 0 ? "-" : `needs ${row.needed.join(", ")}`;
    case "result":
      if (row.task.status === "failed") {
        return row.failure === null ? "failed" : `failed: ${row.failure}`;
      }
      return row.hasResult ? "result ready" : "-";
  }
}
