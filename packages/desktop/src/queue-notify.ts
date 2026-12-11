import { type DaemonClient, errorMessage, type QueueRow } from "@agnostic/core";

export type QueueNotice = { title: string; body: string };

export type NotifierDeps = {
  client: Pick<DaemonClient, "queue" | "events" | "config">;
  /** Electron's Notification behind a function, so a test counts calls. */
  notify: (notice: QueueNotice, onClick: () => void) => void;
  /** Opens the window when there is none, else focuses it. */
  onClick: () => void;
  log: (line: string) => void;
  signal: AbortSignal;
};

// The kinds that can move a row onto or off the queue; pick 8 of the queue design names them.
const REREAD_KINDS = new Set(["task.status", "task.read", "task.deleted"]);

/** The words `agn queue` and the sidebar use for the same row. */
export function noticeFor(row: QueueRow): QueueNotice {
  const title = row.task.title;
  switch (row.kind) {
    case "question":
      return { title: "agnostic", body: `${title} is waiting for an answer` };
    case "blocked": {
      const tools = row.needed.length === 0 ? "a refused tool" : row.needed.join(", ");
      return { title: "agnostic", body: `${title} needs ${tools}` };
    }
    case "result":
      return {
        title: "agnostic",
        body: row.task.status === "failed" ? `${title} failed` : `${title} finished`,
      };
  }
}

/**
 * Seeds from `GET /queue` (the backlog notifies nothing), then re-reads the queue on each event
 * that can change it and notifies once per row that was not in the previous read. A row that
 * leaves and comes back is new again.
 */
export async function createQueueNotifier(deps: NotifierDeps): Promise<void> {
  const seed = await deps.client.queue();
  let known = rowKeys(seed.rows);
  try {
    for await (const event of deps.client.events(seed.cursor, deps.signal)) {
      if (REREAD_KINDS.has(event.kind)) {
        known = await reread(deps, known);
      }
    }
  } catch (cause) {
    if (!deps.signal.aborted) {
      // The next workspace page the app opens starts a new notifier.
      deps.log(`queue notifications stopped: ${errorMessage(cause)}`);
    }
  }
}

async function reread(deps: NotifierDeps, known: Set<string>): Promise<Set<string>> {
  let rows: QueueRow[];
  try {
    rows = (await deps.client.queue()).rows;
  } catch (cause) {
    deps.log(`queue notifications: GET /queue failed: ${errorMessage(cause)}`);
    return known;
  }
  const fresh = rows.filter((row) => !known.has(rowKey(row)));
  if (fresh.length === 0) {
    return rowKeys(rows);
  }
  const queueOn = await queueSwitchOn(deps);
  if (queueOn === null) {
    // Unchanged, so the next re-read offers the same rows again.
    return known;
  }
  // Checked after the config read: a notifier aborted while it waited posts nothing.
  if (queueOn && !deps.signal.aborted) {
    for (const row of fresh) {
      deps.notify(noticeFor(row), deps.onClick);
    }
  }
  return rowKeys(rows);
}

/** Read per new row, not cached: the Settings switch takes effect without a restart. Null when unread. */
async function queueSwitchOn(deps: NotifierDeps): Promise<boolean | null> {
  try {
    return (await deps.client.config()).config.notifications.queue;
  } catch (cause) {
    deps.log(`queue notifications: GET /config failed: ${errorMessage(cause)}`);
    return null;
  }
}

function rowKeys(rows: QueueRow[]): Set<string> {
  return new Set(rows.map(rowKey));
}

function rowKey(row: QueueRow): string {
  return `${row.task.id} ${row.kind}`;
}
