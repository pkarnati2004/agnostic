import type { ConnectionRow } from "@agnostic/core";
import type { DaemonApiError, DaemonClient } from "@agnostic/core/browser";
import { useState } from "react";
import { asDaemonApiError } from "../api/error";
import { Button } from "../components/button";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../components/dialog";
import { FailureNotice } from "../notice/failure-notice";

type RemoveConnectionDialogProps = {
  /** The connection the user asked to remove, or null while nothing is being removed. */
  row: ConnectionRow | null;
  /** `~/.agnostic/mcp.yaml` as the daemon named it; null until the list answered. */
  file: string | null;
  client: DaemonClient;
  onOpenChange: (open: boolean) => void;
  onRemoved: () => void;
};

/** Says what a bot that names the connection will do next, and that no secret goes with it. */
export function RemoveConnectionDialog({ row, ...on }: RemoveConnectionDialogProps) {
  // Keyed by name, so a second one opens without the first's refusal under it.
  return row === null ? null : <Confirm key={row.name} row={row} {...on} />;
}

type ConfirmProps = Omit<RemoveConnectionDialogProps, "row"> & { row: ConnectionRow };

function Confirm({ row, file, client, onOpenChange, onRemoved }: ConfirmProps) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<DaemonApiError | null>(null);
  const remove = () => {
    setBusy(true);
    setFailure(null);
    client.removeConnection(row.name).then(
      () => {
        setBusy(false);
        onRemoved();
        onOpenChange(false);
      },
      (cause: unknown) => {
        setBusy(false);
        setFailure(asDaemonApiError(cause));
      },
    );
  };
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Remove {row.name}?</DialogTitle>
          <DialogDescription className="sr-only">
            Confirm that agn removes the connection {row.name}.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <p className="text-muted-foreground type-body">
            This takes {row.name} out of {file ?? "~/.agnostic/mcp.yaml"}. A bot that names it is
            refused at its next run until you edit the bot or add the connection again. No secret is
            deleted.
          </p>
          {failure !== null && <FailureNotice error={failure} className="border-b-0 px-0" />}
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="ghost" disabled={busy}>
              Cancel
            </Button>
          </DialogClose>
          <Button variant="destructive" onClick={remove} disabled={busy}>
            Remove connection
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
