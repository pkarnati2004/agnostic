import type { Repo } from "@agnostic/core";
import type { DaemonApiError } from "@agnostic/core/browser";
import type { Notices } from "../store/notice-store";

export type RepoAction = "close" | "reopen" | "remove" | "sync";

/** One per repo: what the daemon said about the last action asked of it. */
export type RepoNotices = Notices<{ action: RepoAction; error: DaemonApiError }>;
export type RepoNotice = RepoNotices[string];

const LABEL: Record<RepoAction, string> = {
  close: "Close",
  reopen: "Reopen",
  remove: "Remove",
  sync: "Sync",
};

/** The repo is named because the line sits in a sidebar that lists several of them. */
export function repoNoticeLine(notice: RepoNotice, repo: Pick<Repo, "name">): string {
  return `${LABEL[notice.action]} failed for ${repo.name}: ${notice.error.message}`;
}
