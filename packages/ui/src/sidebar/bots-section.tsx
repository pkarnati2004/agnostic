import type { BotRow, ScheduleRow } from "@agnostic/core";
import type { DaemonApiError } from "@agnostic/core/browser";
import { BookOpen, Bot, CalendarClock, Plus } from "lucide-react";
import { cn } from "../class-names";
import { FailureNotice } from "../notice/failure-notice";
import type { SettingsSectionId } from "../settings/settings-sections";
import { botSecondLine } from "./bot-line";
import { IconAction } from "./icon-action";
import { ROW_LINE_TONE, type RowLine } from "./row-lines";
import { SectionHeading } from "./section";

type BotsSectionProps = {
  /** `GET /bots` in the order it answered; null until the first answer. */
  bots: BotRow[] | null;
  error: DaemonApiError | null;
  /** The bot whose tab is in front, if one is. */
  selected: string | null;
  onSelect: (name: string) => void;
  onNewBot: () => void;
  onSchedules: () => void;
  onMemory: () => void;
  onSettings: (section: SettingsSectionId) => void;
  /** The schedules, for the triggers a bot row names. */
  schedules: ScheduleRow[];
};

/**
 * Every bot in the memory folder, one row each, under a heading that is drawn even with no bots,
 * so this is where a first bot is found.
 */
export function BotsSection(props: BotsSectionProps) {
  const { bots, error } = props;
  const unset = error?.code === "memory-not-set";
  return (
    <section className="px-2 pt-4">
      <SectionHeading
        title="Bots"
        count={bots !== null && bots.length > 0 ? bots.length : undefined}
        actions={
          <>
            <IconAction
              label="New bot"
              tooltip="New bot"
              onClick={props.onNewBot}
              className="size-6"
            >
              <Plus />
            </IconAction>
            <IconAction
              label="Schedules"
              tooltip="Schedules"
              onClick={props.onSchedules}
              className="size-6"
            >
              <CalendarClock />
            </IconAction>
            <IconAction label="Memory" tooltip="Memory" onClick={props.onMemory} className="size-6">
              <BookOpen />
            </IconAction>
          </>
        }
      />
      <div className="flex flex-col gap-0.5">
        {unset && (
          <EmptyRow onClick={() => props.onSettings("memory")}>
            Set up a memory folder to add bots
          </EmptyRow>
        )}
        {!unset && bots !== null && bots.length === 0 && (
          <EmptyRow onClick={props.onNewBot}>No bots yet</EmptyRow>
        )}
        {bots?.map((bot) => (
          <BotButton
            key={bot.name}
            bot={bot}
            line={botSecondLine(bot, props.schedules)}
            selected={bot.name === props.selected}
            onSelect={props.onSelect}
          />
        ))}
        {error !== null && !unset && <FailureNotice error={error} className="px-2" />}
      </div>
    </section>
  );
}

function EmptyRow({ onClick, children }: { onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-[7px] px-2 py-[7px] text-left text-[12.5px] text-muted-foreground",
        "hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:outline-none",
        "focus-visible:ring-2 focus-visible:ring-sidebar-ring",
      )}
    >
      {children}
    </button>
  );
}

type BotButtonProps = {
  bot: BotRow;
  line: RowLine;
  selected: boolean;
  onSelect: (name: string) => void;
};

function BotButton({ bot, line, selected, onSelect }: BotButtonProps) {
  return (
    <button
      type="button"
      data-bot={bot.name}
      data-selected={selected}
      onClick={() => onSelect(bot.name)}
      className={cn(
        "flex flex-col gap-0.5 rounded-[7px] px-2 py-[7px] text-left",
        "hover:bg-sidebar-accent focus-visible:outline-none",
        "focus-visible:ring-2 focus-visible:ring-sidebar-ring",
        selected && "bg-sidebar-accent",
      )}
    >
      <span className="flex w-full items-center gap-[9px]">
        <Bot className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate text-sidebar-foreground text-[13px]">
          {bot.name}
        </span>
      </span>
      <span
        className={cn(
          "truncate pl-[23px]",
          ROW_LINE_TONE[line.tone],
          line.mono ? "type-mono" : "text-[11px]",
        )}
      >
        {line.text}
      </span>
    </button>
  );
}
