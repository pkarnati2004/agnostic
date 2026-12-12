import { cn } from "../class-names";

type SettingsSwitchProps = {
  on: boolean;
  /** What a screen reader hears; the row beside it says the same in words. */
  label: string;
  onChange: (on: boolean) => void;
};

/** An on/off setting: a click asks for the other value, and the row redraws from the answer. */
export function SettingsSwitch({ on, label, onChange }: SettingsSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span
        className={cn(
          "relative inline-block h-5 w-[34px] rounded-full",
          on ? "bg-primary" : "bg-secondary",
        )}
      >
        <span
          className={cn(
            "absolute top-[3px] size-3.5 rounded-full",
            on ? "left-[17px] bg-primary-foreground" : "left-[3px] bg-muted-foreground",
          )}
        />
      </span>
    </button>
  );
}
