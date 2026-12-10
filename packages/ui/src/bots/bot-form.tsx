import type { ConnectionRow, PermissionMode, Profile, RepoListRow } from "@agnostic/core";
import type { ReactNode } from "react";
import { cn } from "../class-names";
import { FIELD } from "../components/field-class";
import { ReposChoice } from "../components/repos-choice";
import { Select, SelectContent, SelectItem, SelectTrigger } from "../components/select";
import { SettingsSwitch } from "../settings/settings-switch";
import type { BotForm } from "./bot-form-state";
import { BotProfileSelect } from "./bot-profile-select";

type BotFormFieldsProps = {
  form: BotForm;
  onChange: (form: BotForm) => void;
  profiles: Profile[];
  /** Active repos, the home repo left out: what a bot's repos can name. */
  repos: RepoListRow[];
  connections: ConnectionRow[];
  /** Names the file has that no connection has, as `GET /bots` reported them. */
  unknown: readonly string[];
  /** The New bot tab asks for a name; a bot's own tab is named already. */
  withName: boolean;
  /** True while a save is out: what is typed then would be overwritten by the saved row. */
  disabled?: boolean;
};

/** The front matter as fields on the left, the instructions on the right; stacked when narrow. */
export function BotFormFields(props: BotFormFieldsProps) {
  const { form, onChange } = props;
  // Every open bot tab stays mounted, so each form's ids carry the bot's name.
  const prefix = props.withName ? "new-bot" : `bot-${form.name}`;
  const id = (field: string) => `${prefix}-${field}`;
  return (
    <fieldset
      disabled={props.disabled}
      className="grid min-w-0 gap-8 md:grid-cols-[minmax(0,340px)_minmax(0,1fr)]"
    >
      <div className="flex min-w-0 flex-col gap-5">
        {props.withName && <NameField id={id("name")} form={form} onChange={onChange} />}
        <Field label="Profile" htmlFor={id("profile")}>
          <BotProfileSelect
            id={id("profile")}
            profiles={props.profiles}
            value={form.profile}
            onChange={(profile) => onChange({ ...form, profile })}
          />
        </Field>
        <ConnectionChoice {...props} />
        <ReposChoice
          name={id("repos")}
          repos={props.repos}
          value={form.repos}
          onChange={(repos) => onChange({ ...form, repos })}
        />
        <Field label="Max running" htmlFor={id("max-running")} hint="Runs of this bot at once.">
          <input
            id={id("max-running")}
            inputMode="numeric"
            value={form.maxRunning}
            onChange={(change) => onChange({ ...form, maxRunning: change.target.value })}
            className={cn(FIELD, "w-24")}
          />
        </Field>
        <Field label="Permission mode" htmlFor={id("permission-mode")}>
          <PermissionSelect
            id={id("permission-mode")}
            value={form.permissionMode}
            onChange={(permissionMode) => onChange({ ...form, permissionMode })}
          />
        </Field>
        <Allowances form={form} onChange={onChange} />
      </div>
      <Field label="Instructions" htmlFor={id("instructions")}>
        <textarea
          id={id("instructions")}
          rows={12}
          value={form.instructions}
          onChange={(change) => onChange({ ...form, instructions: change.target.value })}
          className={cn(FIELD, "h-auto min-h-[16rem] py-2 type-mono")}
        />
      </Field>
    </fieldset>
  );
}

type NameFieldProps = { id: string } & Pick<BotFormFieldsProps, "form" | "onChange">;

function NameField({ id, form, onChange }: NameFieldProps) {
  return (
    <Field label="Name" htmlFor={id} hint="Letters, digits, - and _.">
      <input
        id={id}
        value={form.name}
        autoComplete="off"
        spellCheck={false}
        onChange={(change) => onChange({ ...form, name: change.target.value })}
        className={cn(FIELD, "type-mono")}
      />
    </Field>
  );
}

type FieldProps = { label: string; htmlFor: string; hint?: string; children: ReactNode };

function Field({ label, htmlFor, hint, children }: FieldProps) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 text-sm">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {hint !== undefined && <span className="text-muted-foreground text-xs">{hint}</span>}
    </div>
  );
}

/**
 * One box per connection, and one for each name the file has that none answers to. Those stay in
 * the list once unchecked, so a mistaken click can be undone without a Revert.
 */
function ConnectionChoice({ form, onChange, connections, unknown }: BotFormFieldsProps) {
  const names = [
    ...new Set([...connections.map((row) => row.name), ...unknown, ...form.connections]),
  ];
  const toggle = (name: string, on: boolean) =>
    onChange({
      ...form,
      connections: on
        ? [...form.connections, name]
        : form.connections.filter((one) => one !== name),
    });
  return (
    <fieldset className="flex flex-col gap-1.5 text-sm">
      <legend className="mb-2">Connections</legend>
      {names.length === 0 && (
        <span className="text-muted-foreground text-xs">No connections yet.</span>
      )}
      {names.map((name) => (
        <label key={name} className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={form.connections.includes(name)}
            onChange={(change) => toggle(name, change.target.checked)}
            className="size-4 accent-primary"
          />
          <span className="type-mono">{name}</span>
          {unknown.includes(name) && (
            <span className="text-muted-foreground text-xs">(no such connection)</span>
          )}
        </label>
      ))}
    </fieldset>
  );
}

const MODES: { value: PermissionMode; line: string }[] = [
  { value: "default", line: "the harness's normal prompts" },
  { value: "edits", line: "edits accepted" },
  { value: "full", line: "every tool allowed" },
];

function PermissionSelect(props: {
  id: string;
  value: PermissionMode;
  onChange: (value: PermissionMode) => void;
}) {
  const line = MODES.find((mode) => mode.value === props.value)?.line;
  const pick = (value: string) => {
    const mode = MODES.find((one) => one.value === value);
    if (mode !== undefined) {
      props.onChange(mode.value);
    }
  };
  return (
    <Select value={props.value} onValueChange={pick}>
      <SelectTrigger id={props.id} aria-label="Permission mode">
        <span>
          {props.value} <span className="text-muted-foreground">· {line}</span>
        </span>
      </SelectTrigger>
      <SelectContent>
        {MODES.map((mode) => (
          <SelectItem key={mode.value} value={mode.value}>
            <span className="type-mono">{mode.value}</span>
            <span className="text-muted-foreground type-meta">{mode.line}</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const ALLOWANCES = [
  { key: "allowIgnoreBudget", label: "Ignore the budget" },
  { key: "allowSkipTests", label: "Skip tests" },
  { key: "allowPush", label: "Push" },
  { key: "allowPr", label: "Open a PR" },
] as const;

/** What a run of the bot may ask for; each is off until turned on here. */
function Allowances({ form, onChange }: Pick<BotFormFieldsProps, "form" | "onChange">) {
  return (
    <div className="flex flex-col gap-2 text-sm">
      {ALLOWANCES.map(({ key, label }) => (
        <span key={key} className="flex items-center justify-between gap-3">
          {label}
          <SettingsSwitch
            on={form[key]}
            label={label}
            onChange={(on) => onChange({ ...form, [key]: on })}
          />
        </span>
      ))}
    </div>
  );
}
