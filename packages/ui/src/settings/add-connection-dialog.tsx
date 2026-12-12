import type { ConnectionRow, RepoListRow } from "@agnostic/core";
import type { DaemonApiError, DaemonClient } from "@agnostic/core/browser";
import { type ReactNode, useEffect, useState } from "react";
import { asDaemonApiError } from "../api/error";
import { cn } from "../class-names";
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
import { ReposChoice } from "../components/repos-choice";
import { FailureNotice } from "../notice/failure-notice";
import { KeyValueRows } from "./connection-fields";
import { BLANK_CONNECTION, type ConnectionForm, connectionRequest } from "./connection-request";

type AddConnectionDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  client: DaemonClient;
  /** The repos a connection can name: active ones, the home repo left out. */
  repos: RepoListRow[];
  onAdded: (row: ConnectionRow) => void;
};

/** `agn connect` as a form: the daemon writes mcp.yaml and refuses a literal that looks like a token. */
export function AddConnectionDialog(props: AddConnectionDialogProps) {
  const add = useAddConnection(props);
  const { form, setForm } = add;
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add connection</DialogTitle>
          <DialogDescription>
            An MCP server for this machine. Bots that name it and the repos you pick get it.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <Field id="connection-name" label="Name">
            <input
              id="connection-name"
              value={form.name}
              placeholder="linear"
              onChange={(change) => setForm({ ...form, name: change.target.value })}
              className={cn(FIELD, "type-mono")}
            />
          </Field>
          <KindChoice form={form} onChange={setForm} />
          {form.kind === "remote" ? (
            <RemoteFields form={form} onChange={setForm} />
          ) : (
            <CommandFields form={form} onChange={setForm} />
          )}
          <ReposChoice
            name="connection-repos"
            repos={props.repos}
            value={form.repos}
            onChange={(repos) => setForm({ ...form, repos })}
            noneHint="With none checked, only a bot that names the connection gets it."
          />
          {add.problem !== null && (
            <p role="alert" className="text-destructive text-sm">
              {add.problem}
            </p>
          )}
          {add.failure !== null && (
            <FailureNotice error={add.failure} className="border-b-0 px-0" />
          )}
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="ghost">Cancel</Button>
          </DialogClose>
          <Button onClick={add.submit} disabled={add.busy}>
            Add connection
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type FieldsProps = { form: ConnectionForm; onChange: (form: ConnectionForm) => void };

function KindChoice({ form, onChange }: FieldsProps) {
  return (
    <fieldset className="flex gap-5 text-sm">
      <legend className="sr-only">Transport</legend>
      {(["remote", "stdio"] as const).map((kind) => (
        <label key={kind} className="flex items-center gap-2">
          <input
            type="radio"
            name="connection-kind"
            checked={form.kind === kind}
            onChange={() => onChange({ ...form, kind })}
            className="size-4 accent-primary"
          />
          {kind === "remote" ? "Remote" : "Command"}
        </label>
      ))}
    </fieldset>
  );
}

function RemoteFields({ form, onChange }: FieldsProps) {
  return (
    <>
      <Field id="connection-url" label="URL">
        <input
          id="connection-url"
          value={form.url}
          placeholder="https://mcp.example.com/mcp"
          autoComplete="off"
          spellCheck={false}
          onChange={(change) => onChange({ ...form, url: change.target.value })}
          className={cn(FIELD, "type-mono")}
        />
      </Field>
      <Group label="Headers">
        <KeyValueRows
          noun="Header"
          rows={form.headers}
          onChange={(headers) => onChange({ ...form, headers })}
        />
      </Group>
    </>
  );
}

function CommandFields({ form, onChange }: FieldsProps) {
  return (
    <>
      <Field id="connection-command" label="Command">
        <input
          id="connection-command"
          value={form.command}
          placeholder="npx"
          onChange={(change) => onChange({ ...form, command: change.target.value })}
          className={cn(FIELD, "type-mono")}
        />
      </Field>
      <Field id="connection-args" label="Args, one per line">
        <textarea
          id="connection-args"
          rows={3}
          autoComplete="off"
          spellCheck={false}
          value={form.args}
          onChange={(change) => onChange({ ...form, args: change.target.value })}
          className={cn(FIELD, "h-auto py-2 type-mono")}
        />
      </Field>
      <Group label="Env">
        <KeyValueRows
          noun="Variable"
          rows={form.env}
          onChange={(env) => onChange({ ...form, env })}
        />
      </Group>
    </>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 text-sm">
      <label htmlFor={id}>{label}</label>
      {children}
    </div>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 text-sm">
      <span>{label}</span>
      {children}
    </div>
  );
}

/**
 * Closing clears the form, so a typed literal does not stay in the page's memory until the next
 * open. A problem the page can see is never sent.
 */
function useAddConnection(props: AddConnectionDialogProps) {
  const [form, setForm] = useState<ConnectionForm>(BLANK_CONNECTION);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [failure, setFailure] = useState<DaemonApiError | null>(null);
  useEffect(() => {
    if (!props.open) {
      setForm(BLANK_CONNECTION);
      setBusy(false);
      setProblem(null);
      setFailure(null);
    }
  }, [props.open]);

  const submit = () => {
    if (busy) {
      return;
    }
    const request = connectionRequest(form);
    setFailure(null);
    if ("problem" in request) {
      setProblem(request.problem);
      return;
    }
    setProblem(null);
    setBusy(true);
    props.client.addConnection(request.body).then(
      (response) => {
        setBusy(false);
        props.onAdded(response.connection);
        props.onOpenChange(false);
      },
      (cause: unknown) => {
        setBusy(false);
        setFailure(asDaemonApiError(cause));
      },
    );
  };

  return { form, setForm, busy, problem, failure, submit };
}
