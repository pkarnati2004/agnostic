import type {
  BotRow,
  ConnectionRow,
  Profile,
  RepoListRow,
  ScheduleRow,
  Task,
  TaskListRow,
} from "@agnostic/core";
import type { DaemonApiError, DaemonClient } from "@agnostic/core/browser";
import { Plus } from "lucide-react";
import { type ReactNode, useState } from "react";
import { asDaemonApiError } from "../api/error";
import { cn } from "../class-names";
import { Button } from "../components/button";
import { FailureNotice } from "../notice/failure-notice";
import { ScheduleRows } from "../schedules/schedule-rows";
import { CopyButton } from "../settings/copy-button";
import { BotFormFields } from "./bot-form";
import { editRequest, formFromBot, isDirty } from "./bot-form-state";
import { BotHeader } from "./bot-header";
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
  /** Every schedule; this bot's are picked out by `row.bot`. */
  schedules: ScheduleRow[];
  /** Opens the page's Add schedule dialog with this bot picked. */
  onAddSchedule: (bot: string) => void;
  /** After a pause, resume or remove in the Schedules block. */
  onSchedulesChanged: () => void;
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
        <BotHeader
          bot={bot}
          client={props.client}
          onStarted={props.onStarted}
          onRemove={() => setRemoving(true)}
        />
        {bot.problem !== null ? (
          <BrokenBot bot={bot} onRemove={() => setRemoving(true)} />
        ) : (
          <BotEditor {...props} />
        )}
        <Block title="Schedules">
          <BotSchedules {...props} />
        </Block>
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
      {edit.dirty && (
        <p className="text-muted-foreground type-meta">
          Run now uses the saved file. Save first to run with these changes.
        </p>
      )}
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
  // The row the form was read from, the newest row known (a save's answer or a re-read), and the
  // last `bot` prop. Until the re-read after a save lands, the prop is older than the answer.
  const [base, setBase] = useState(bot);
  const [latest, setLatest] = useState(bot);
  const [seen, setSeen] = useState(bot);
  const [form, setForm] = useState(() => formFromBot(bot));
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<DaemonApiError | null>(null);
  const dirty = isDirty(form, base);
  const adopt = (row: BotRow) => {
    setBase(row);
    setLatest(row);
    setForm(formFromBot(row));
  };
  // A re-read of `/bots` refreshes a form with no edits in it; with edits, Revert reads it, and so
  // does a form whose edits were typed back to the older row.
  if (bot !== seen) {
    setSeen(bot);
    setLatest(bot);
    if (!dirty) {
      adopt(bot);
    }
  } else if (!dirty && base !== latest) {
    adopt(latest);
  }
  const request = editRequest(form);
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
  return { base, form, setForm, dirty, problem, busy, failure, save, revert: () => adopt(latest) };
}

/**
 * This bot's schedules, removable here even when its file does not parse. A new one needs a bot
 * that can run, so Add schedule waits for the file to parse.
 */
function BotSchedules(props: BotTabProps) {
  const { bot } = props;
  const rows = props.schedules.filter((row) => row.bot === bot.name);
  const tasks = Object.fromEntries(props.tasks.map((task) => [task.id, task]));
  return (
    <div className="flex flex-col gap-2">
      {rows.length === 0 ? (
        <p className="text-muted-foreground type-meta">No schedules yet.</p>
      ) : (
        <ScheduleRows
          rows={rows}
          client={props.client}
          tasks={tasks}
          showBot={false}
          onOpenTask={props.onOpenTask}
          onChanged={props.onSchedulesChanged}
          onStarted={props.onStarted}
        />
      )}
      <span>
        <Button
          variant="outline"
          size="sm"
          disabled={bot.problem !== null}
          onClick={() => props.onAddSchedule(bot.name)}
        >
          <Plus />
          Add schedule
        </Button>
      </span>
    </div>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-muted-foreground type-label">{title}</h3>
      {children}
    </section>
  );
}
