import {
  type BotDefinition,
  newId,
  type Recommendation,
  type Repo,
  type Task,
  type TaskOrigin,
  worktreePath,
} from "@agnostic/core";
import type { DaemonContext } from "./app.js";
import { assertBotSlotFree } from "./bot-guard.js";
import { assertFolderFree } from "./folder-guard.js";
import { titleFromPrompt } from "./task-title.js";

export type QueuedRow = {
  profileId: string;
  recommendation: Recommendation | null;
  /** Null for every run but a compare's; `task.created` carries it, so the page learns the group. */
  compareId: string | null;
  /** `bot` for a bot run, whose limits the insert checks; `task.created` carries its name. */
  origin: TaskOrigin;
  bot: BotDefinition | null;
  /** Name of the remote MCP client that started the task, or null for local starts. */
  startedBy?: string | null;
  /** A schedule fire's: any open run of the bot refuses the insert, whatever its maxRunning. */
  exclusive: boolean;
};

/**
 * The row a run starts as, before anything is on disk. The folder guard, a bot's maxRunning and
 * the row they protect are one SQLite transaction, which better-sqlite3 runs synchronously: two
 * runs arriving at once cannot both see a free slot.
 */
export function insertQueued(
  ctx: DaemonContext,
  repo: Repo,
  req: { prompt: string; title?: string },
  of: QueuedRow,
): Task {
  const { profileId, recommendation } = of;
  const id = newId();
  const now = new Date().toISOString();
  return ctx.ledger.transaction(() => {
    assertFolderFree(ctx.ledger, repo);
    if (of.bot !== null) {
      assertBotSlotFree(ctx.ledger, of.bot, { exclusive: of.exclusive });
    }
    const task = ctx.ledger.tasks.insert({
      id,
      repoId: repo.id,
      title: req.title ?? titleFromPrompt(req.prompt),
      prompt: req.prompt,
      profileId,
      worktreePath: repo.kind === "git" ? worktreePath(ctx.paths, repo.id, id) : null,
      branch: null,
      status: "queued",
      origin: of.origin,
      baseCommit: null,
      compareId: of.compareId,
      bot: of.bot?.name ?? null,
      startedBy: of.startedBy ?? null,
      createdAt: now,
      updatedAt: now,
      ...(recommendation === null ? {} : { recommendation }),
    });
    if (recommendation !== null) {
      // `chosenProfileId` is what the task actually started on, which is the pick unless the
      // user overrode it; that difference is the whole value of the row.
      ctx.ledger.events.append({
        ts: now,
        taskId: id,
        repoId: repo.id,
        kind: "recommendation.made",
        payload: { recommendation, chosenProfileId: profileId },
      });
    }
    return task;
  });
}
