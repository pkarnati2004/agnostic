import type { BotRow, TaskListRow } from "@agnostic/core";
import { Bot, ExternalLink, GitPullRequest, Play, Trash2, X } from "lucide-react";
import { useState } from "react";
import { Button } from "../components/button";
import type { BoardCard, BoardColumn } from "./board-markdown";

type BoardCardDrawerProps = {
  card: BoardCard;
  columnId: string;
  columns: BoardColumn[];
  tasks: TaskListRow[];
  bots: BotRow[];
  onSave: (next: BoardCard, nextColumnId: string) => void;
  onRemove: () => void;
  onClose: () => void;
  onOpenTask?: (taskId: string) => void;
  onOpenBot?: (botName: string) => void;
  onStartTask?: (prompt: string) => void;
};

/** Inspector panel for a Kanban card: edit fields, move column, attach task/bot/PR, or start work. */
export function BoardCardDrawer(props: BoardCardDrawerProps) {
  const [title, setTitle] = useState(props.card.title);
  const [note, setNote] = useState(props.card.note);
  const [columnId, setColumnId] = useState(props.columnId);
  const [taskId, setTaskId] = useState(props.card.taskId ?? "");
  const [botName, setBotName] = useState(props.card.botName ?? "");
  const [pr, setPr] = useState(props.card.pr ?? "");

  const linkedTask = props.tasks.find((t) => t.id === taskId) ?? null;

  const commit = () => {
    const cleanTitle = title.trim();
    if (cleanTitle === "") {
      return;
    }
    const targetCol = props.columns.find((col) => col.id === columnId);
    const done = targetCol ? targetCol.title.toLowerCase() === "done" : props.card.done;
    props.onSave(
      {
        ...props.card,
        title: cleanTitle,
        note: note.trim(),
        done,
        taskId: taskId.trim() || null,
        botName: botName.trim() || null,
        pr: pr.trim() || null,
      },
      columnId,
    );
  };

  return (
    <aside
      aria-label="Card details"
      className="glass-popover flex w-80 shrink-0 flex-col gap-3.5 overflow-y-auto border-border border-l p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground type-label">Card details</span>
        <button
          type="button"
          aria-label="Close card details"
          onClick={props.onClose}
          className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>

      <Field label="Title">
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="w-full rounded-lg border border-border bg-background/70 px-2.5 py-1.5 text-[13px] outline-none focus:ring-1 focus:ring-ring"
        />
      </Field>

      <Field label="Column">
        <select
          aria-label="Column"
          value={columnId}
          onChange={(e) => setColumnId(e.target.value)}
          className="w-full rounded-lg border border-border bg-background/70 px-2.5 py-1.5 text-[13px]"
        >
          {props.columns.map((col) => (
            <option key={col.id} value={col.id}>
              {col.title}
            </option>
          ))}
        </select>
      </Field>

      <Field label="Notes">
        <textarea
          rows={3}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Acceptance notes or links…"
          className="w-full resize-none rounded-lg border border-border bg-background/70 px-2.5 py-1.5 text-[12.5px] outline-none focus:ring-1 focus:ring-ring"
        />
      </Field>

      <Field label="Attached session">
        <select
          aria-label="Attached session"
          value={taskId}
          onChange={(e) => setTaskId(e.target.value)}
          className="w-full rounded-lg border border-border bg-background/70 px-2.5 py-1.5 text-[12.5px]"
        >
          <option value="">None</option>
          {props.tasks.map((task) => (
            <option key={task.id} value={task.id}>
              {task.title} ({task.status})
            </option>
          ))}
        </select>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {linkedTask !== null && props.onOpenTask !== undefined && (
            <Button size="sm" variant="outline" onClick={() => props.onOpenTask?.(linkedTask.id)}>
              <ExternalLink />
              Open session
            </Button>
          )}
          {props.onStartTask !== undefined && (
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                props.onStartTask?.(
                  note.trim() === "" ? title.trim() : `${title.trim()}\n\n${note.trim()}`,
                )
              }
            >
              <Play />
              Start task
            </Button>
          )}
        </div>
      </Field>

      <Field label="Attached bot">
        <div className="flex items-center gap-1.5">
          <select
            aria-label="Attached bot"
            value={botName}
            onChange={(e) => setBotName(e.target.value)}
            className="min-w-0 flex-1 rounded-lg border border-border bg-background/70 px-2.5 py-1.5 text-[12.5px]"
          >
            <option value="">None</option>
            {props.bots.map((bot) => (
              <option key={bot.name} value={bot.name}>
                {bot.name}
              </option>
            ))}
          </select>
          {botName !== "" && props.onOpenBot !== undefined && (
            <Button size="sm" variant="ghost" onClick={() => props.onOpenBot?.(botName)}>
              <Bot />
              Open
            </Button>
          )}
        </div>
      </Field>

      <Field label="GitHub PR (optional)">
        <div className="flex items-center gap-1.5 rounded-lg border border-border bg-background/70 px-2.5 py-1.5">
          <GitPullRequest className="size-3.5 shrink-0 text-muted-foreground" />
          <input
            type="text"
            value={pr}
            onChange={(e) => setPr(e.target.value)}
            placeholder="#42 or URL"
            aria-label="GitHub PR"
            className="min-w-0 flex-1 bg-transparent text-[12.5px] outline-none"
          />
        </div>
      </Field>

      <div className="mt-auto flex items-center justify-between border-border border-t pt-3">
        <Button size="sm" variant="ghost" onClick={props.onRemove}>
          <Trash2 />
          Remove card
        </Button>
        <Button size="sm" onClick={commit}>
          Save card
        </Button>
      </div>
    </aside>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-muted-foreground text-[11.5px] font-medium">{label}</span>
      {children}
    </div>
  );
}
