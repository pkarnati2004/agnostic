import type { BotRow, Task } from "@agnostic/core";
import type { DaemonApiError, DaemonClient } from "@agnostic/core/browser";
import { MoreHorizontal, Play } from "lucide-react";
import { useState } from "react";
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

type BotHeaderProps = {
  bot: BotRow;
  client: DaemonClient;
  onStarted: (task: Task) => void;
  onRemove: () => void;
};

/** The name, Run now with its one-line prompt, and the menu that removes the bot. */
export function BotHeader(props: BotHeaderProps) {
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
