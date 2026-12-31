import type { TaskListRow, TaskStep, TaskStepsResponse } from "@agnostic/core";
import type { DaemonClient } from "@agnostic/core/browser";
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  FileText,
  MessageSquare,
  Send,
  Sparkles,
  Terminal,
  Wrench,
} from "lucide-react";
import { type FormEvent, useState } from "react";
import { cn } from "../class-names";
import { Button } from "../components/button";

export type TaskThreadViewProps = {
  task: TaskListRow;
  data: TaskStepsResponse;
  client: DaemonClient;
  onRefresh: () => void;
  onOpenTerminal: () => void;
};

/**
 * Chat / Steps first view for interactive coding tasks: shows the original prompt, collapsible
 * work steps parsed from the agent's transcript, assistant responses, a waiting prompt card when
 * the agent needs input, and a bottom reply bar powered by `POST /tasks/:id/message`.
 */
export function TaskThreadView(props: TaskThreadViewProps) {
  const { task, data } = props;
  const [stepsOpen, setStepsOpen] = useState(task.status === "running");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const workSteps = data.steps.filter((step) => isWorkStep(step.kind));
  const messages = data.steps.filter(
    (step) =>
      step.kind === "assistant" ||
      (step.kind === "user" && !isPromptBoilerplate(step.detail ?? step.title)),
  );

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
        <div className="mx-auto flex w-full max-w-[760px] flex-col gap-4">
          <PromptCard prompt={data.prompt} />
          {workSteps.length > 0 && (
            <StepsCard
              steps={workSteps}
              open={stepsOpen}
              onToggle={() => setStepsOpen(!stepsOpen)}
            />
          )}
          <ConversationBlocks messages={messages} result={data.result} />
          {task.status === "waiting" && <WaitingCard onOpenTerminal={props.onOpenTerminal} />}
        </div>
      </div>
      <ReplyBar
        draft={draft}
        sending={sending}
        feedback={feedback}
        onDraft={setDraft}
        onSubmit={submit}
        onOpenTerminal={props.onOpenTerminal}
      />
    </div>
  );
}

function PromptCard({ prompt }: { prompt: string }) {
  return (
    <section className="glass-card rounded-[20px] px-5 py-4">
      <p className="mb-1.5 text-muted-foreground type-label">Your request, as you wrote it</p>
      <p className="whitespace-pre-wrap text-[14.5px] leading-relaxed text-foreground">{prompt}</p>
    </section>
  );
}

function StepsCard({
  steps,
  open,
  onToggle,
}: {
  steps: TaskStep[];
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <section className="glass-card overflow-hidden rounded-[20px]">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full items-center gap-2 px-5 py-3 text-left text-[13px] font-medium text-foreground hover:bg-accent/40"
      >
        {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        <span>
          Worked · {steps.length} {steps.length === 1 ? "step" : "steps"}
        </span>
      </button>
      {open && (
        <ul className="glass-divider divide-y border-t px-5 py-1.5">
          {steps.map((step) => (
            <li key={step.id} className="flex items-start gap-2.5 py-2 text-[12.5px]">
              <StepIcon kind={step.kind} />
              <div className="min-w-0 flex-1">
                <span className="font-medium text-foreground">{step.title}</span>
                {step.detail !== null && (
                  <span className="ml-1.5 break-all text-muted-foreground type-mono">
                    {step.detail}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ConversationBlocks({ messages, result }: { messages: TaskStep[]; result: string | null }) {
  if (messages.length === 0 && result === null) {
    return (
      <p className="px-1 text-muted-foreground text-sm">
        Watching the session transcript. Switch to Terminal at any time for raw live output.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {messages.map((step) => (
        <article
          key={step.id}
          className={cn(
            "rounded-[20px] px-5 py-4 text-[14px] leading-relaxed",
            step.kind === "user" ? "glass-card-active ml-8" : "glass-card",
          )}
        >
          <p className="mb-1.5 text-muted-foreground type-label">
            {step.kind === "user" ? "You" : "Agent"}
          </p>
          <p className="whitespace-pre-wrap text-foreground">{step.detail ?? step.title}</p>
        </article>
      ))}
      {messages.length === 0 && result !== null && (
        <article className="glass-card rounded-[20px] px-5 py-4 text-[14px] leading-relaxed">
          <p className="mb-1.5 text-muted-foreground type-label">Summary</p>
          <p className="whitespace-pre-wrap text-foreground">{result}</p>
        </article>
      )}
    </div>
  );
}

function WaitingCard({ onOpenTerminal }: { onOpenTerminal: () => void }) {
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border px-5 py-4"
      style={{
        borderColor: "color-mix(in srgb, var(--status-waiting) 38%, transparent)",
        backgroundColor: "color-mix(in srgb, var(--status-waiting) 12%, transparent)",
      }}
    >
      <div>
        <p className="font-medium text-[13px] text-foreground">Waiting on you</p>
        <p className="text-muted-foreground text-xs">
          Reply in the box below, or open the live terminal to answer an interactive prompt.
        </p>
      </div>
      <Button variant="outline" size="sm" className="rounded-full" onClick={onOpenTerminal}>
        <Terminal />
        Open terminal
      </Button>
    </div>
  );
}

function ReplyBar(props: {
  draft: string;
  sending: boolean;
  feedback: string | null;
  onDraft: (next: string) => void;
  onSubmit: (event: FormEvent) => void;
  onOpenTerminal: () => void;
}) {
  return (
    <form onSubmit={props.onSubmit} className="glass-divider shrink-0 border-t px-6 py-3.5">
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-1.5">
        <div className="glass-card flex items-center gap-2.5 rounded-full px-4 py-1.5">
          <MessageSquare className="size-4 shrink-0 text-muted-foreground" />
          <input
            type="text"
            value={props.draft}
            onChange={(e) => props.onDraft(e.target.value)}
            placeholder="Send a follow-up to this agent…"
            aria-label="Reply to agent"
            disabled={props.sending}
            className="min-w-0 flex-1 bg-transparent py-1 text-[13.5px] outline-none placeholder:text-muted-foreground"
          />
          <Button
            type="submit"
            size="sm"
            className="rounded-full px-3.5"
            disabled={props.sending || props.draft.trim() === ""}
          >
            <Send />
            Send
          </Button>
        </div>
        {props.feedback !== null && (
          <p className="px-2 text-muted-foreground text-xs">{props.feedback}</p>
        )}
      </div>
    </form>
  );
}

function isPromptBoilerplate(text: string): boolean {
  return /^# Task [a-z0-9]+:/i.test(text.trim()) && text.includes("## Spec");
}

function isWorkStep(kind: TaskStep["kind"]): boolean {
  return kind !== "user" && kind !== "assistant";
}

function StepIcon({ kind }: { kind: TaskStep["kind"] }) {
  const cls = "mt-0.5 size-3.5 shrink-0 text-muted-foreground";
  switch (kind) {
    case "read":
      return <FileText className={cls} />;
    case "edited":
      return <FileCode2 className={cls} />;
    case "ran":
      return <Terminal className={cls} />;
    case "thought":
      return <Sparkles className={cls} />;
    default:
      return <Wrench className={cls} />;
  }
}
