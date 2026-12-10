import type {
  BotRow,
  ConnectionRow,
  Profile,
  RepoListRow,
  Task,
  TaskListRow,
} from "@agnostic/core";
import type { DaemonApiError, DaemonClient } from "@agnostic/core/browser";
import { MoreHorizontal, Play } from "lucide-react";
import { type ReactNode, useState } from "react";
import { asDaemonApiError } from "../api/error";
import { cn } from "../class-names";
import { Button } from "../components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../components/dropdown-menu";
import { FIELD } from "../components/field-class";
import { FailureNotice } from "../notice/failure-notice";
import { NoticeLine } from "../notice/notice-line";
import { CopyButton } from "../settings/copy-button";
import { BotFormFields } from "./bot-form";
import { editRequest, formFromBot, isDirty } from "./bot-form-state";
import { BotRuns } from "./bot-runs";
import { RemoveBotDialog } from "./remove-bot-dialog";

type BotTabProps = {
  bot: BotRow;
  client: DaemonClient;
  /** False while another tab is in front: the tab stays mounted, so an unsaved form survives. */
  active: boolean;
  profiles: Profile[];
  repos: RepoListRow[];
  connections: ConnectionRow[];
  /** Every task the page has; the bot's own runs are picked out by `task.bot`. */
  tasks: TaskListRow[];
  now: number;
  onOpenTask: (taskId: string) => void;
  onStarted: (task: Task) => void;
  onSaved: () => void;
  onRemoved: () => void;
};

/** One bot: run it, edit its file through the form, see its latest runs, remove it. */
export function BotTab(props: BotTabProps) {
  const { bot } = props;
  const [removing, setRemoving] = useState(false);
  return (
    <div
      hidden={!props.active}
      // The attribute alone loses to the `flex` this layout needs, so a class hides it as well.
      className={cn("min-h-0 flex-1 flex-col overflow-y-auto", props.active ? "flex" : "hidden")}
    >
      <div className="flex w-full max-w-[1080px] flex-col gap-6 p-6">
        <BotHeader {...props} onRemove={() => setRemoving(true)} />
        {bot.problem !== null ? (
          <BrokenBot bot={bot} onRemove={() => setRemoving(true)} />
        ) : (
          <BotEditor {...props} />
        )}
        <Block title="Recent runs">
          <BotRuns
            runs={props.tasks.filter((task) => task.bot === bot.name)}
            now={props.now}
            onOpen={props.onOpenTask}
          />
        </Block>
      </div>
      <RemoveBotDialog
        bot={removing ? bot : null}
        client={props.client}
        onOpenChange={setRemoving}
        onRemoved={props.onRemoved}
      />
    </div>
  );
}

/** The name, Run now with its one-line prompt, and the menu that removes the bot. */
function BotHeader(props: BotTabProps & { onRemove: () => void }) {
  const { bot, client, onStarted } = props;
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<DaemonApiError | null>(null);
  const run = () => {
    setBusy(true);
    setFailure(null);
    const text = prompt.trim();
    client.runBot(bot.name, text === "" ? {} : { prompt: text }).then(
      (response) => {
        setBusy(false);
        setPrompt("");
        onStarted(response.task);
      },
      (cause: unknown) => {
        setBusy(false);
        setFailure(asDaemonApiError(cause));
      },
    );
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <h2 className="min-w-0 flex-1 truncate font-semibold text-[17px]">{bot.name}</h2>
        {bot.problem === null && (
          <>
            <input
              aria-label="Prompt for this run"
              value={prompt}
              placeholder="Prompt (optional)"
              onChange={(change) => setPrompt(change.target.value)}
              className={cn(FIELD, "w-72 min-w-0")}
            />
            <Button onClick={run} disabled={busy}>
              <Play />
              Run now
            </Button>
          </>
        )}
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label={`More for ${bot.name}`}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem tone="destructive" onSelect={props.onRemove}>
              Remove bot…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {bot.problem !== null && <NoticeLine tone="error">{bot.problem}</NoticeLine>}
      {failure !== null && <FailureNotice error={failure} className="border-b-0 px-0" />}
    </div>
  );
}

/** A file that does not parse has no fields to show: where it is, and the way to remove it. */
function BrokenBot({ bot, onRemove }: { bot: BotRow; onRemove: () => void }) {
  return (
    <div className="flex flex-col gap-3 text-sm">
      <span className="flex items-center gap-2">
        <span className="type-mono">{bot.file}</span>
        <CopyButton text={bot.file} label="Copy the bot file path" />
      </span>
      <span>
        <Button variant="destructive" onClick={onRemove}>
          Remove bot…
        </Button>
      </span>
    </div>
  );
}

/** The form, Save and Revert. After a save the form reads the row the daemon answered. */
function BotEditor(props: BotTabProps) {
  const edit = useBotEdit(props);
  return (
    <div className="flex flex-col gap-4">
      <BotFormFields
        form={edit.form}
        onChange={edit.setForm}
        profiles={props.profiles}
        repos={props.repos}
        connections={props.connections}
        unknown={edit.base.unknownConnections}
        withName={false}
        disabled={edit.busy}
      />
      <div className="flex items-center gap-2">
        <Button onClick={edit.save} disabled={!edit.dirty || edit.busy || edit.problem !== null}>
          Save
        </Button>
        <Button variant="ghost" onClick={edit.revert} disabled={!edit.dirty || edit.busy}>
          Revert
        </Button>
      </div>
      {edit.dirty && edit.problem !== null && (
        <p role="alert" className="text-destructive text-sm">
          {edit.problem}
        </p>
      )}
      {edit.failure !== null && <FailureNotice error={edit.failure} className="border-b-0 px-0" />}
    </div>
  );
}

function useBotEdit({ bot, client, onSaved }: BotTabProps) {
  // The row the form was read from: a re-read of `/bots` refreshes a form with no edits in it.
  const [base, setBase] = useState(bot);
  const [form, setForm] = useState(() => formFromBot(bot));
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<DaemonApiError | null>(null);
  const dirty = isDirty(form, base);
  if (bot !== base && !dirty) {
    setBase(bot);
    setForm(formFromBot(bot));
  }
  const request = editRequest(form);
  const adopt = (row: BotRow) => {
    setBase(row);
    setForm(formFromBot(row));
  };
  const save = () => {
    if ("problem" in request) {
      return;
    }
    setBusy(true);
    setFailure(null);
    client.editBot(bot.name, request.body).then(
      (response) => {
        setBusy(false);
        adopt(response.bot);
        onSaved();
      },
      (cause: unknown) => {
        setBusy(false);
        setFailure(asDaemonApiError(cause));
      },
    );
  };
  const problem = "problem" in request ? request.problem : null;
  return { base, form, setForm, dirty, problem, busy, failure, save, revert: () => adopt(bot) };
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-muted-foreground type-label">{title}</h3>
      {children}
    </section>
  );
}
