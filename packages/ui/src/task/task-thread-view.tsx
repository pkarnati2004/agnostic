import type { TaskListRow, TaskStepsResponse } from "@agnostic/core";
import type { DaemonClient } from "@agnostic/core/browser";
import { type FormEvent, useState } from "react";
import {
  FormattedText,
  PendingPromptCard,
  ReplyBar,
  StepsCard,
  WaitingCard,
} from "./task-thread-parts";
import { buildConversationTurns, type ConversationTurn } from "./task-turns";

export type TaskThreadViewProps = {
  task: TaskListRow;
  data: TaskStepsResponse;
  client: DaemonClient;
  onRefresh: () => void;
  onOpenTerminal: () => void;
};

/**
 * True chronological ADE back-and-forth conversation view:
 * Turn N = User message -> inline collapsible Work Steps -> Agent Markdown response,
 * plus live interactive TUI prompt cards (e.g. "Hooks need review") and a bottom reply pill.
 */
export function TaskThreadView(props: TaskThreadViewProps) {
  const { task, data } = props;
  const [openSteps, setOpenSteps] = useState<Set<string>>(() => new Set());
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const turns = buildConversationTurns(data.prompt, data.steps, data.result);
  const pendingPrompt = data.pendingPrompt ?? null;

  const toggleSteps = (turnId: string) => {
    setOpenSteps((prev) => {
      const next = new Set(prev);
      if (next.has(turnId)) {
        next.delete(turnId);
      } else {
        next.add(turnId);
      }
      return next;
    });
  };

  const sendChoice = (key: string, label: string) => {
    if (sending) {
      return;
    }
    setSending(true);
    setFeedback(null);
    props.client
      .sendTaskMessage(task.id, { key })
      .then(
        () => {
          setFeedback(`Sent "${label}" to the live terminal.`);
          props.onRefresh();
        },
        (err: unknown) => {
          setFeedback(err instanceof Error ? err.message : "Could not send choice.");
        },
      )
      .finally(() => setSending(false));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = draft.trim();
    if (text === "" || sending) {
      return;
    }
    setSending(true);
    setFeedback(null);
    props.client
      .sendTaskMessage(task.id, { text })
      .then(
        (res) => {
          setDraft("");
          setFeedback(res.via === "live" ? "Sent to live session." : "Resumed session with reply.");
          props.onRefresh();
        },
        (err: unknown) => {
          setFeedback(err instanceof Error ? err.message : "Could not send message.");
        },
      )
      .finally(() => setSending(false));
  };

  return (
    <div
      data-thread-view="steps"
      className="flex min-h-0 flex-1 flex-col overflow-hidden bg-transparent"
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto flex w-full max-w-[760px] flex-col gap-5">
          {turns.map((turn) => (
            <TurnBlock
              key={turn.id}
              turn={turn}
              stepsOpen={openSteps.has(turn.id)}
              onToggleSteps={() => toggleSteps(turn.id)}
            />
          ))}

          {pendingPrompt !== null && (
            <PendingPromptCard
              prompt={pendingPrompt}
              busy={sending}
              onPick={sendChoice}
              onOpenTerminal={props.onOpenTerminal}
            />
          )}

          {pendingPrompt === null && task.status === "waiting" && (
            <WaitingCard onOpenTerminal={props.onOpenTerminal} />
          )}
        </div>
      </div>

      <ReplyBar
        draft={draft}
        sending={sending}
        blocked={pendingPrompt !== null}
        feedback={feedback}
        onDraft={setDraft}
        onSubmit={submit}
      />
    </div>
  );
}

function TurnBlock({
  turn,
  stepsOpen,
  onToggleSteps,
}: {
  turn: ConversationTurn;
  stepsOpen: boolean;
  onToggleSteps: () => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      {turn.user !== null && (
        <div className="flex justify-end">
          <div className="glass-card-active max-w-[85%] rounded-[20px] rounded-tr-md px-4 py-3 text-[13.5px] leading-relaxed text-foreground">
            <p className="whitespace-pre-wrap">{turn.user}</p>
          </div>
        </div>
      )}
      {turn.steps.length > 0 && (
        <StepsCard steps={turn.steps} open={stepsOpen} onToggle={onToggleSteps} />
      )}
      {turn.responses.map((res) => (
        <article
          key={res.id}
          className="space-y-2 px-1 text-[14px] leading-relaxed text-foreground"
        >
          <p className="text-muted-foreground type-label">Agent</p>
          <FormattedText text={res.detail ?? res.title} />
        </article>
      ))}
    </div>
  );
}
