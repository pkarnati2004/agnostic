import type { TaskPendingPrompt, TaskStep } from "@agnostic/core";
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  FileText,
  Loader2,
  MessageSquare,
  Send,
  Sparkles,
  Terminal,
  Wrench,
} from "lucide-react";
import { type FormEvent, Fragment, type ReactNode } from "react";
import { Button } from "../components/button";

export function StepsCard({
  steps,
  open,
  live = false,
  onToggle,
}: {
  steps: TaskStep[];
  open: boolean;
  live?: boolean;
  onToggle: () => void;
}) {
  return (
    <section className="glass-card overflow-hidden rounded-2xl">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-[12.5px] font-medium text-foreground hover:bg-accent/40"
      >
        <span className="flex items-center gap-2">
          {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
          <span>
            {live ? "Working" : "Worked"} · {steps.length} {steps.length === 1 ? "step" : "steps"}
          </span>
        </span>
        <span className="text-muted-foreground text-[11px]">
          {open ? "Hide steps" : "Show steps"}
        </span>
      </button>
      {open && (
        <ul className="glass-divider divide-y border-t px-4 py-1.5">
          {steps.map((step) => (
            <li key={step.id} className="flex items-start gap-2.5 py-2 text-[12px]">
              <StepIcon kind={step.kind} />
              <div className="min-w-0 flex-1">
                <span className="glass-pill mr-2 inline-block rounded px-1.5 py-px text-[10.5px] font-medium text-muted-foreground">
                  {step.title}
                </span>
                {step.detail !== null && (
                  <span className="break-all text-foreground/90 type-mono">{step.detail}</span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function LiveActivityRow({
  label,
  onOpenTerminal,
}: {
  label: string;
  onOpenTerminal: () => void;
}) {
  return (
    <div className="glass-card flex items-center justify-between gap-3 rounded-2xl px-4 py-2.5 text-xs">
      <span className="flex min-w-0 items-center gap-2.5 font-medium text-foreground">
        <Loader2
          aria-hidden
          className="size-3.5 shrink-0 animate-spin"
          style={{ color: "var(--status-running)" }}
        />
        <span className="truncate">{label}</span>
      </span>
      <button
        type="button"
        onClick={onOpenTerminal}
        className="glass-pill shrink-0 rounded-full px-2.5 py-0.5 text-[11px] text-muted-foreground hover:text-foreground"
      >
        Terminal
      </button>
    </div>
  );
}

export function PendingPromptCard({
  prompt,
  busy,
  onPick,
  onOpenTerminal,
}: {
  prompt: TaskPendingPrompt;
  busy: boolean;
  onPick: (key: string, label: string) => void;
  onOpenTerminal: () => void;
}) {
  return (
    <section
      aria-label="Interactive terminal prompt"
      className="flex flex-col gap-3 rounded-[22px] border p-5"
      style={{
        borderColor: "color-mix(in srgb, var(--status-waiting) 42%, transparent)",
        backgroundColor: "color-mix(in srgb, var(--status-waiting) 12%, transparent)",
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span
          className="text-xs font-semibold uppercase tracking-wider"
          style={{ color: "var(--status-waiting)" }}
        >
          Terminal paused on a choice
        </span>
        <Button variant="outline" size="sm" className="rounded-full" onClick={onOpenTerminal}>
          <Terminal />
          Open terminal
        </Button>
      </div>
      <div>
        <h3 className="font-semibold text-[15px] text-foreground">{prompt.title}</h3>
        <p className="mt-0.5 text-muted-foreground text-[13px]">{prompt.body}</p>
      </div>
      {prompt.choices.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {prompt.choices.map((choice) => (
            <button
              key={choice.key}
              type="button"
              disabled={busy}
              onClick={() => onPick(choice.key, choice.label)}
              className="glass-card flex items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-left text-[13px] font-medium text-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              <span>{choice.label}</span>
              <span className="text-muted-foreground text-xs type-mono">↵</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

export function WaitingCard({ onOpenTerminal }: { onOpenTerminal: () => void }) {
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

export function ReplyBar(props: {
  draft: string;
  sending: boolean;
  blocked: boolean;
  feedback: string | null;
  onDraft: (next: string) => void;
  onSubmit: (event: FormEvent) => void;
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
            placeholder={
              props.blocked
                ? "Pick a terminal option above first, or switch to Terminal…"
                : "Reply to agent, ask for changes, or follow up…"
            }
            aria-label="Reply to agent"
            disabled={props.sending || props.blocked}
            className="min-w-0 flex-1 bg-transparent py-1 text-[13.5px] outline-none placeholder:text-muted-foreground"
          />
          <Button
            type="submit"
            size="sm"
            className="rounded-full px-3.5"
            disabled={props.sending || props.blocked || props.draft.trim() === ""}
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

/** Lightweight safe Markdown rendering (paragraphs, **bold**, and `inline code`). */
export function FormattedText({ text }: { text: string }) {
  const blocks: { id: string; content: string }[] = [];
  let cursor = 0;
  for (const para of text.split(/\n{2,}/)) {
    blocks.push({ id: `p:${cursor}`, content: para });
    cursor += para.length + 2;
  }
  return (
    <div className="space-y-2.5">
      {blocks.map((block) => (
        <p key={block.id} className="whitespace-pre-wrap">
          {inlineNodes(block.content)}
        </p>
      ))}
    </div>
  );
}

function inlineNodes(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  const out: ReactNode[] = [];
  let offset = 0;
  for (const part of parts) {
    const key = `s:${offset}`;
    offset += part.length;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      out.push(
        <strong key={key} className="font-semibold">
          {part.slice(2, -2)}
        </strong>,
      );
    } else if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      out.push(
        <code key={key} className="rounded-md bg-secondary px-1.5 py-0.5 type-mono">
          {part.slice(1, -1)}
        </code>,
      );
    } else {
      out.push(<Fragment key={key}>{part}</Fragment>);
    }
  }
  return out;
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
