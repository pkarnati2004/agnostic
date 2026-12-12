import type { BotRow, ConnectionRow, RepoListRow } from "@agnostic/core";
import { looksLikeSecret } from "@agnostic/core/browser";
import { harnessIdentity } from "@agnostic/registry/browser";

export type ConnectionSummary = {
  transport: string;
  repos: string;
  /** The names behind `repos`, for the tooltip; empty for `all` and for none. */
  repoNames: string[];
  secrets: string;
  usedBy: string;
  delivery: string;
};

/**
 * One connection as the Settings row prints it. Secrets are names and the daemon's `set` flag;
 * a header or env value is never read here, so it cannot reach the page. The daemon does not check
 * a URL's userinfo and query or a command's args, so those are trimmed here before they are drawn.
 */
export function connectionSummary(
  row: ConnectionRow,
  bots: BotRow[],
  repos: RepoListRow[],
): ConnectionSummary {
  const users = bots.filter((bot) => bot.connections.includes(row.name)).map((bot) => bot.name);
  return {
    transport: transportLine(row),
    repos: reposLine(row.repos),
    repoNames:
      row.repos === "all"
        ? []
        : row.repos.map((id) => repos.find((repo) => repo.id === id)?.name ?? id),
    secrets:
      row.secrets.length === 0
        ? "-"
        : row.secrets
            .map((secret) => `$${secret.name} ${secret.set ? "set" : "not set"}`)
            .join(", "),
    usedBy: users.length === 0 ? "-" : users.join(", "),
    delivery: deliveryLine(row.delivery),
  };
}

function transportLine(row: ConnectionRow): string {
  if (row.kind === "remote") {
    return `remote · ${urlLine(row.url)}`;
  }
  const args = row.args.map((arg) => (looksLikeSecret(arg) ? "…" : arg));
  return `stdio · ${[row.command, ...args].join(" ")}`;
}

/** Scheme, host and path: a token in the userinfo, the query or the fragment stays off the page. */
function urlLine(text: string): string {
  if (!URL.canParse(text)) {
    // The daemon parsed it once; a text it let through unparsed is cut at the first `?` or `#`.
    return (text.split(/[?#]/)[0] ?? "").replace(/\/\/[^/@]*@/, "//");
  }
  const url = new URL(text);
  return `${url.protocol}//${url.host}${url.pathname}`;
}

function reposLine(repos: ConnectionRow["repos"]): string {
  if (repos === "all") {
    return "all repos";
  }
  if (repos.length === 0) {
    return "no repos";
  }
  return repos.length === 1 ? "1 repo" : `${repos.length} repos`;
}

function deliveryLine(delivery: ConnectionRow["delivery"]): string {
  if (delivery.length === 0) {
    return "none yet";
  }
  const names = delivery
    .filter((target) => target.available)
    .map((target) => harnessIdentity(target.harness).name);
  return names.length === 0 ? "none available" : names.join(", ");
}
