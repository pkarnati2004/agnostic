import type { RepoListRow } from "@agnostic/core";

/**
 * Where the task will run, in the order the line reads: the machine, the repo, and what agn does
 * with the checkout. A folder repo has no branch to leave, so its task edits the folder in place;
 * a home run works in its own run directory.
 */
export function contextLine(repo: RepoListRow | null): string[] {
  return ["This machine", repo?.name ?? "No repo", workspace(repo?.kind ?? "git")];
}

function workspace(kind: RepoListRow["kind"]): string {
  switch (kind) {
    case "folder":
      return "In place";
    case "home":
      return "Run directory";
    case "git":
      return "New worktree";
  }
}
