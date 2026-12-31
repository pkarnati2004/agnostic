import { type Appearance, COLOR_MODES, type ColorMode } from "@agnostic/core/browser";
import { useState } from "react";
import { cn } from "../class-names";
import {
  applyBackdropMode,
  applyGlassMode,
  type BackdropMode,
  type GlassMode,
  readBackdropMode,
  readGlassMode,
} from "../styles/glass-preference";
import { SettingsGroupHeading, SettingsRow } from "./settings-row";

const MODE_LABELS: Record<ColorMode, string> = { dark: "Dark", light: "Light", system: "System" };

const BACKDROP_OPTIONS: readonly { id: BackdropMode; label: string }[] = [
  { id: "prismatic", label: "Prismatic" },
  { id: "alpine", label: "Alpine" },
];

const GLASS_OPTIONS: readonly { id: GlassMode; label: string }[] = [
  { id: "liquid", label: "Liquid Glass" },
  { id: "reduced", label: "Reduced" },
];

type AppearanceSectionProps = {
  appearance: Appearance;
  onMode: (mode: ColorMode) => void;
};

/** Unified Liquid Glass Appearance controls: Color scheme (Light/Dark/System), Backdrop, Transparency. */
export function AppearanceSection(props: AppearanceSectionProps) {
  const [glass, setGlass] = useState<GlassMode>(() => readGlassMode(localStorage));
  const [backdrop, setBackdrop] = useState<BackdropMode>(() => readBackdropMode(localStorage));

  const pickGlass = (next: GlassMode) => {
    setGlass(next);
    applyGlassMode(document.documentElement, localStorage, next);
  };
  const pickBackdrop = (next: BackdropMode) => {
    setBackdrop(next);
    applyBackdropMode(document.documentElement, localStorage, next);
  };

  return (
    <>
      <SettingsGroupHeading
        title="Liquid Glass"
        description="Unified light and dark frosted glass palette with Prismatic or Alpine atmospheric wash."
      />
      <div className="mt-4 flex flex-col">
        <SettingsRow label="Mode" description="System follows macOS Light or Dark appearance.">
          <SegmentedControl
            legend="Mode"
            name="appearance-mode"
            value={props.appearance.mode}
            options={COLOR_MODES.map((id) => ({ id, label: MODE_LABELS[id] }))}
            onChange={props.onMode}
          />
        </SettingsRow>
        <SettingsRow
          label="Backdrop"
          description="Ambient gradient behind the floating glass panes."
        >
          <SegmentedControl
            legend="Backdrop"
            name="appearance-backdrop"
            value={backdrop}
            options={BACKDROP_OPTIONS}
            onChange={pickBackdrop}
          />
        </SettingsRow>
        <SettingsRow
          label="Surface transparency"
          description="Frosted glass panels, or solid surfaces with reduced transparency."
        >
          <SegmentedControl
            legend="Surface transparency"
            name="appearance-glass"
            value={glass}
            options={GLASS_OPTIONS}
            onChange={pickGlass}
          />
        </SettingsRow>
      </div>
    </>
  );
}

function SegmentedControl<T extends string>({
  legend,
  name,
  value,
  options,
  onChange,
}: {
  legend: string;
  name: string;
  value: T;
  options: readonly { id: T; label: string }[];
  onChange: (next: T) => void;
}) {
  return (
    <fieldset className="glass-pill flex rounded-full p-[3px]">
      <legend className="sr-only">{legend}</legend>
      {options.map((option) => (
        <label
          key={option.id}
          className={cn(
            "cursor-pointer rounded-full px-3.5 py-[5px] text-[12.5px] font-medium transition-colors",
            "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
            option.id === value
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <input
            type="radio"
            name={name}
            className="sr-only"
            checked={option.id === value}
            onChange={() => onChange(option.id)}
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}
