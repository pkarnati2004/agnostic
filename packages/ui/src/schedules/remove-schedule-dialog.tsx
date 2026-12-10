import type { ScheduleRow } from "@agnostic/core";
import { type DaemonApiError, type DaemonClient, formatTrigger } from "@agnostic/core/browser";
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

type RemoveScheduleDialogProps = {
  /** The schedule the user asked to remove, or null while nothing is being removed. */
  row: ScheduleRow | null;
  client: DaemonClient;
  onOpenChange: (open: boolean) => void;
  onRemoved: () => void;
};

/** Names the schedule by its bot and trigger, and says the runs it started stay. */
export function RemoveScheduleDialog({ row, ...on }: RemoveScheduleDialogProps) {
  // Keyed by id, so a second one opens without the first's refusal under it.
  return row === null ? null : <Confirm key={row.id} row={row} {...on} />;
}

type ConfirmProps = Omit<RemoveScheduleDialogProps, "row"> & { row: ScheduleRow };

function Confirm({ row, client, onOpenChange, onRemoved }: ConfirmProps) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<DaemonApiError | null>(null);
  const remove = () => {
    setBusy(true);
    setFailure(null);
    client.removeSchedule(row.id).then(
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
          <DialogTitle>Remove this schedule?</DialogTitle>
          <DialogDescription className="sr-only">
            Confirm that agn removes the schedule {row.id}.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <p className="text-muted-foreground type-body">
            {`${row.bot} · ${formatTrigger(row.trigger)}. Runs it started stay.`}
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
            Remove schedule
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
