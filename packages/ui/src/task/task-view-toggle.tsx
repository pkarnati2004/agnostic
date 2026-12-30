import { MessageSquareText, Terminal } from "lucide-react";
import { cn } from "../class-names";

export type TaskViewMode = "steps" | "terminal";

type TaskViewToggleProps = {
  mode: TaskViewMode;
  onChange: (mode: TaskViewMode) => void;
};

/** Pill segmented switch in the task header: Chat / Steps first, live Terminal one click away. */
export function TaskViewToggle({ mode, onChange }: TaskViewToggleProps) {
  return (
    <div
      role="tablist"
      aria-label="Task view mode"
      className="glass-pill inline-flex items-center gap-0.5 rounded-full border border-border p-0.5"
    >
      <ToggleButton
        active={mode === "steps"}
        onClick={() => onChange("steps")}
        label="Chat / Steps"
        icon={<MessageSquareText className="size-3" />}
      />
      <ToggleButton
        active={mode === "terminal"}
        onClick={() => onChange("terminal")}
        label="Terminal"
        icon={<Terminal className="size-3" />}
      />
    </div>
  );
}

function ToggleButton(props: {
  active: boolean;
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={props.active}
      onClick={props.onClick}
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-colors",
        props.active
          ? "bg-primary text-primary-foreground shadow-xs"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      {props.icon}
      <span>{props.label}</span>
    </button>
  );
}
