import type { RepoListRow } from "@agnostic/core";

type ReposChoiceProps = {
  /** The radio group's name, so two forms on one page do not share a selection. */
  name: string;
  /** The repos that can be picked: active ones, the home repo left out. */
  repos: RepoListRow[];
  value: "all" | string[];
  onChange: (value: "all" | string[]) => void;
  /** What "Only these" with nothing checked means for the thing being set up. */
  noneHint?: string;
};

/** All repos, or the ones checked. */
export function ReposChoice({ name, repos, value, onChange, noneHint }: ReposChoiceProps) {
  const only = value === "all" ? null : value;
  const toggle = (id: string, on: boolean) =>
    onChange(on ? [...(only ?? []), id] : (only ?? []).filter((one) => one !== id));
  return (
    <fieldset className="flex flex-col gap-2 text-sm">
      <legend className="mb-2">Repos</legend>
      <label className="flex items-center gap-2">
        <input
          type="radio"
          name={name}
          checked={only === null}
          onChange={() => onChange("all")}
          className="size-4 accent-primary"
        />
        All repos
      </label>
      <label className="flex items-center gap-2">
        <input
          type="radio"
          name={name}
          checked={only !== null}
          onChange={() => onChange([])}
          className="size-4 accent-primary"
        />
        Only these
      </label>
      {only !== null && (
        <div className="flex flex-col gap-1.5 pl-6">
          {repos.map((repo) => (
            <label key={repo.id} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={only.includes(repo.id)}
                onChange={(change) => toggle(repo.id, change.target.checked)}
                className="size-4 accent-primary"
              />
              {repo.name}
            </label>
          ))}
          {noneHint !== undefined && (
            <span className="text-muted-foreground text-xs">{noneHint}</span>
          )}
        </div>
      )}
    </fieldset>
  );
}
