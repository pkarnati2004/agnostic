import type { TaskListRow, TaskStepsResponse } from "@agnostic/core";
import type { DaemonClient } from "@agnostic/core/browser";
import { type FormEvent, useEffect, useRef, useState } from "react";
import {
  FormattedText,
  LiveActivityRow,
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
 * Renders exact interleaved Agent messages and tool/thought step groups, auto-expands the active
 * step group while the agent is working, displays live terminal activity ("Working (37s)"), and
 * surfaces interactive TUI prompt cards when paused on a choice menu.
 */
export function TaskThreadView(props: TaskThreadViewProps) {
  const { task, data } = props;
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const turns = buildConversationTurns(data.prompt, data.steps, data.result);
  const pendingPrompt = data.pendingPrompt ?? null;
  const working = task.status === "running" || task.status === "queued";
  const lastStepGroupId = findLastStepGroupId(turns);
  const liveLabel = data.activity ?? (task.status === "queued" ? "Queued…" : "Working…");

  useEffect(() => {
    void data.steps.length;
    void data.activity;
    const el = scrollRef.current;
    if (el !== null && el.scrollHeight - el.scrollTop - el.clientHeight < 180) {
      el.scrollTop = el.scrollHeight;
    }
  }, [data.steps.length, data.activity]);

  const isOpen = (segId: string): boolean => {
    const explicit = toggled[segId];
    if (explicit !== undefined) {
      return explicit;
    }
    return working && segId === lastStepGroupId;
  };

  const toggleSteps = (segId: string) => {
    const current = isOpen(segId);
    setToggled((prev) => ({ ...prev, [segId]: !current }));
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
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto flex w-full max-w-[760px] flex-col gap-5">
          {turns.map((turn) => (
            <TurnBlock
              key={turn.id}
              turn={turn}
              working={working}
              lastStepGroupId={lastStepGroupId}
              isOpen={isOpen}
              onToggleSteps={toggleSteps}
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

          {pendingPrompt === null && working && (
            <LiveActivityRow label={liveLabel} onOpenTerminal={props.onOpenTerminal} />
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
  working,
  lastStepGroupId,
  isOpen,
  onToggleSteps,
}: {
  turn: ConversationTurn;
  working: boolean;
  lastStepGroupId: string | null;
  isOpen: (segId: string) => boolean;
  onToggleSteps: (segId: string) => void;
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
      {turn.segments.map((seg) =>
        seg.kind === "steps" ? (
          <StepsCard
            key={seg.id}
            steps={seg.steps}
            open={isOpen(seg.id)}
            live={working && seg.id === lastStepGroupId}
            onToggle={() => onToggleSteps(seg.id)}
          />
        ) : (
          <article
            key={seg.step.id}
            className="space-y-2 px-1 text-[14px] leading-relaxed text-foreground"
          >
            <p className="text-muted-foreground type-label">Agent</p>
            <FormattedText text={seg.step.detail ?? seg.step.title} />
          </article>
        ),
      )}
    </div>
  );
}

function findLastStepGroupId(turns: ConversationTurn[]): string | null {
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    const segments = turns[i]?.segments ?? [];
    for (let j = segments.length - 1; j >= 0; j -= 1) {
      const seg = segments[j];
      if (seg !== undefined && seg.kind === "steps") {
        return seg.id;
      }
    }
  }
  return null;
}
