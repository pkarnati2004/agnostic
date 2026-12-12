import type { BotRow } from "@agnostic/core";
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

type RemoveBotDialogProps = {
  /** The bot the user asked to remove, or null while nothing is being removed. */
  bot: BotRow | null;
  client: DaemonClient;
  onOpenChange: (open: boolean) => void;
  onRemoved: () => void;
};

/** Says what goes with the file and what stays: the runs, and any schedule that names the bot. */
export function RemoveBotDialog({ bot, ...on }: RemoveBotDialogProps) {
  // Keyed by name, so a second one opens without the first's refusal under it.
  return bot === null ? null : <Confirm key={bot.name} bot={bot} {...on} />;
}

type ConfirmProps = Omit<RemoveBotDialogProps, "bot"> & { bot: BotRow };

function Confirm({ bot, client, onOpenChange, onRemoved }: ConfirmProps) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<DaemonApiError | null>(null);
  const remove = () => {
    setBusy(true);
    setFailure(null);
    client.removeBot(bot.name).then(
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
          <DialogTitle>Remove {bot.name}?</DialogTitle>
          <DialogDescription className="sr-only">
            Confirm that agn deletes the bot file of {bot.name}.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <p className="text-muted-foreground type-body">
            This deletes {bot.file}. Its runs and their results stay in the task list. A schedule
            for it stays and reads "problem: bot missing" until you remove it.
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
            Remove bot
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
