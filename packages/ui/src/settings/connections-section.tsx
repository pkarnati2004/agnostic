import type { BotRow, ConnectionRow, RepoListRow } from "@agnostic/core";
import type { DaemonApiError, DaemonClient } from "@agnostic/core/browser";
import { Plus } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Button } from "../components/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/tooltip";
import { FailureNotice } from "../notice/failure-notice";
import { AddConnectionDialog } from "./add-connection-dialog";
import { connectionSummary } from "./connection-lines";
import { RemoveConnectionDialog } from "./remove-connection-dialog";
import { SettingsBox } from "./settings-box";

type ConnectionsSectionProps = {
  client: DaemonClient;
  /** Null until `GET /connections` answers. */
  rows: ConnectionRow[] | null;
  /** `~/.agnostic/mcp.yaml` as the daemon named it, for the Remove confirmation. */
  file: string | null;
  bots: BotRow[] | null;
  /** The page's last `/bots` failure; `memory-not-set` means no bots, which "used by" shows as `-`. */
  botsError: DaemonApiError | null;
  repos: RepoListRow[];
  error: DaemonApiError | null;
  /** Re-reads the list after an add or a remove. */
  onChanged: () => void;
};

/** The machine's MCP servers: what each reaches and which secrets it names, never a value. */
export function ConnectionsSection(props: ConnectionsSectionProps) {
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<ConnectionRow | null>(null);
  const choices = props.repos.filter((repo) => repo.status === "active" && repo.kind !== "home");
  return (
    <>
      <div className="mt-3.5 flex items-center gap-3">
        <p className="min-w-0 flex-1 text-muted-foreground type-meta">
          MCP servers in <span className="type-mono">{props.file ?? "~/.agnostic/mcp.yaml"}</span>.
          Secrets show by name and whether each is set, never a value.
        </p>
        <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
          <Plus />
          Add connection
        </Button>
      </div>
      {props.error !== null && <FailureNotice error={props.error} className="mt-3 px-0" />}
      {props.botsError !== null && props.botsError.code !== "memory-not-set" && (
        <FailureNotice error={props.botsError} className="mt-3 px-0" />
      )}
      {props.rows !== null && props.rows.length === 0 && (
        <p className="mt-4 text-muted-foreground type-meta">No connections yet.</p>
      )}
      {props.rows !== null && props.rows.length > 0 && (
        <SettingsBox>
          {props.rows.map((row) => (
            <Connection
              key={row.name}
              row={row}
              bots={props.bots ?? []}
              repos={props.repos}
              onRemove={() => setRemoving(row)}
            />
          ))}
        </SettingsBox>
      )}
      <AddConnectionDialog
        open={adding}
        onOpenChange={setAdding}
        client={props.client}
        repos={choices}
        onAdded={props.onChanged}
      />
      <RemoveConnectionDialog
        row={removing}
        file={props.file}
        client={props.client}
        onOpenChange={(open) => setRemoving(open ? removing : null)}
        onRemoved={props.onChanged}
      />
    </>
  );
}

type ConnectionProps = {
  row: ConnectionRow;
  bots: BotRow[];
  repos: RepoListRow[];
  onRemove: () => void;
};

function Connection({ row, bots, repos, onRemove }: ConnectionProps) {
  const summary = connectionSummary(row, bots, repos);
  return (
    <div
      data-connection={row.name}
      className="flex flex-col gap-2 border-border border-b px-3.5 py-3 last:border-b-0"
    >
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1 truncate font-medium text-[13.5px]">{row.name}</span>
        <Button variant="ghost" size="sm" onClick={onRemove}>
          Remove…
        </Button>
      </div>
      <span className="truncate text-muted-foreground type-mono">{summary.transport}</span>
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 type-meta">
        <Term label="Repos">
          {summary.repoNames.length === 0 ? (
            summary.repos
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className="underline decoration-dotted underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {summary.repos}
                </button>
              </TooltipTrigger>
              <TooltipContent>{summary.repoNames.join(", ")}</TooltipContent>
            </Tooltip>
          )}
        </Term>
        <Term label="Secrets">{summary.secrets}</Term>
        <Term label="Used by">{summary.usedBy}</Term>
        <Term label="Delivery">{summary.delivery}</Term>
      </dl>
    </div>
  );
}

function Term({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 truncate">{children}</dd>
    </>
  );
}
