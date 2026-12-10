import type { BotRow, RepoListRow, ScheduleRow } from "@agnostic/core";
import { CoreError, type DaemonClient } from "@agnostic/core/browser";
import { useEffect, useState } from "react";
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
import { FIELD } from "../components/field-class";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../components/select";
import { FailureNotice } from "../notice/failure-notice";
import { blankScheduleForm, type ScheduleForm, scheduleRequest } from "./schedule-request";
import { ScheduleField, ScheduleTriggerFields } from "./schedule-trigger-fields";

type AddScheduleDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  client: DaemonClient;
  /** Null until `GET /bots` first answers. */
  bots: BotRow[] | null;
  /** The page's repos; a run can start in an active one other than the home repo. */
  repos: RepoListRow[];
  /** The bot a bot tab opened the dialog for, which the Bot select then holds; null to pick. */
  preset: string | null;
  onAdded: (row: ScheduleRow) => void;
};

// Radix's Select has no empty value, so "no repo" is a value of its own.
const NO_REPO = "none";

/** `agn schedule add` as a form; a trigger the grammar refuses is drawn here and never sent. */
export function AddScheduleDialog(props: AddScheduleDialogProps) {
  const add = useAddSchedule(props);
  const { form, setForm } = add;
  const bot = add.bots?.find((row) => row.name === form.bot);
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add schedule</DialogTitle>
          <DialogDescription>
            Run a bot at a time of day, on an interval, or on a change.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <BotField
            bots={add.bots}
            value={form.bot}
            onChange={(name) => setForm({ ...form, bot: name, repo: null })}
            fixed={props.preset !== null}
          />
          <ScheduleTriggerFields form={form} onChange={setForm} />
          <ChoiceField
            id="schedule-repo"
            label="Repo"
            value={form.repo ?? NO_REPO}
            onChange={(id) => setForm({ ...form, repo: id === NO_REPO ? null : id })}
            options={repoOptions(bot, props.repos)}
          />
          <ScheduleField id="schedule-prompt" label="Prompt (optional)">
            <input
              id="schedule-prompt"
              value={form.prompt}
              onChange={(change) => setForm({ ...form, prompt: change.target.value })}
              className={FIELD}
            />
          </ScheduleField>
          {add.failure !== null && (
            <FailureNotice error={add.failure} className="border-b-0 px-0" />
          )}
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="ghost">Cancel</Button>
          </DialogClose>
          <Button onClick={add.submit} disabled={add.busy || bot === undefined}>
            Add schedule
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type BotFieldProps = {
  bots: BotRow[] | null;
  value: string;
  onChange: (name: string) => void;
  fixed: boolean;
};

function BotField({ bots, value, onChange, fixed }: BotFieldProps) {
  if (bots === null || bots.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        {bots === null ? "Loading…" : "No bot can be scheduled. Add a bot first."}
      </p>
    );
  }
  return (
    <ChoiceField
      id="schedule-bot"
      label="Bot"
      value={value}
      onChange={onChange}
      options={bots.map((row) => ({ value: row.name, label: row.name }))}
      disabled={fixed}
    />
  );
}

type ChoiceFieldProps = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  disabled?: boolean;
};

function ChoiceField({ id, label, value, onChange, options, disabled }: ChoiceFieldProps) {
  return (
    <ScheduleField id={id} label={label}>
      <Select value={value} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger id={id} aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </ScheduleField>
  );
}

/** None, then the active repos the bot's file lets it run in, the home repo left out. */
function repoOptions(bot: BotRow | undefined, repos: RepoListRow[]) {
  const allowed = bot?.limits.repos ?? [];
  const usable = repos.filter(
    (repo) =>
      repo.status === "active" &&
      repo.kind !== "home" &&
      (allowed === "all" || allowed.includes(repo.id)),
  );
  return [
    { value: NO_REPO, label: "None" },
    ...usable.map((repo) => ({ value: repo.id, label: repo.name })),
  ];
}

/**
 * The form starts over at each open, on the preset bot or the first one. A bot whose file does
 * not parse cannot run, so it is not offered.
 */
function useAddSchedule(props: AddScheduleDialogProps) {
  const bots = props.bots?.filter((bot) => bot.problem === null) ?? null;
  const first = props.preset ?? bots?.[0]?.name ?? "";
  const [form, setForm] = useState<ScheduleForm>(() => blankScheduleForm(first));
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<CoreError | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: an open is the one reset; `first` rides along.
  useEffect(() => {
    if (props.open) {
      setForm(blankScheduleForm(first));
      setBusy(false);
      setFailure(null);
    }
  }, [props.open]);
  // A dialog opened before `/bots` answered picks the first bot once the list arrives.
  if (form.bot === "" && first !== "") {
    setForm({ ...form, bot: first });
  }

  const submit = () => {
    if (busy) {
      return;
    }
    let body: ReturnType<typeof scheduleRequest>;
    try {
      body = scheduleRequest(form);
    } catch (cause) {
      if (!(cause instanceof CoreError)) {
        throw cause;
      }
      setFailure(cause);
      return;
    }
    setFailure(null);
    setBusy(true);
    props.client.addSchedule(body).then(
      (response) => {
        setBusy(false);
        props.onAdded(response.schedule);
        props.onOpenChange(false);
      },
      (cause: unknown) => {
        setBusy(false);
        setFailure(asDaemonApiError(cause));
      },
    );
  };
  return { bots, form, setForm, busy, failure, submit };
}
