import type { BotRow, ConnectionRow, Profile, RepoListRow } from "@agnostic/core";
import type { DaemonApiError, DaemonClient } from "@agnostic/core/browser";
import { useState } from "react";
import { asDaemonApiError } from "../api/error";
import { cn } from "../class-names";
import { Button } from "../components/button";
import { FailureNotice } from "../notice/failure-notice";
import { BotFormFields } from "./bot-form";
import { blankBotForm, editRequest } from "./bot-form-state";

type NewBotTabProps = {
  client: DaemonClient;
  /** False while another tab is in front: the tab stays mounted, so the draft survives. */
  active: boolean;
  profiles: Profile[];
  repos: RepoListRow[];
  connections: ConnectionRow[];
  /** The bot the daemon wrote: the page opens its tab in place of this one. */
  onCreated: (bot: BotRow) => void;
};

/** The bot form with a Name field, writing `<memory>/bots/<name>.md` in one `POST /bots`. */
export function NewBotTab(props: NewBotTabProps) {
  const [form, setForm] = useState(blankBotForm);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<DaemonApiError | null>(null);
  const request = editRequest(form);
  const name = form.name.trim();
  // The instructions are required, so Create waits for them rather than drawing a refusal.
  const ready = name !== "" && form.instructions.trim() !== "" && !busy;
  const create = () => {
    if ("problem" in request) {
      return;
    }
    setBusy(true);
    setFailure(null);
    props.client.addBot({ name, edit: request.body }).then(
      (response) => {
        setBusy(false);
        props.onCreated(response.bot);
      },
      (cause: unknown) => {
        setBusy(false);
        setFailure(asDaemonApiError(cause));
      },
    );
  };
  return (
    <div
      hidden={!props.active}
      // The attribute alone loses to the `flex` this layout needs, so a class hides it as well.
      className={cn("min-h-0 flex-1 flex-col overflow-y-auto", props.active ? "flex" : "hidden")}
    >
      <div className="flex w-full max-w-[1080px] flex-col gap-6 p-6">
        <h2 className="font-semibold text-[17px]">New bot</h2>
        <BotFormFields
          form={form}
          onChange={setForm}
          profiles={props.profiles}
          repos={props.repos}
          connections={props.connections}
          unknown={[]}
          withName
          disabled={busy}
        />
        <span>
          <Button onClick={create} disabled={!ready || "problem" in request}>
            Create
          </Button>
        </span>
        {ready && "problem" in request && (
          <p role="alert" className="text-destructive text-sm">
            {request.problem}
          </p>
        )}
        {failure !== null && <FailureNotice error={failure} className="border-b-0 px-0" />}
      </div>
    </div>
  );
}
