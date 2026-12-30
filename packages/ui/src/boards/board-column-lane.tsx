import type { TaskListRow } from "@agnostic/core";
import { ArrowLeft, ArrowRight, Bot, GitPullRequest, Plus, Terminal } from "lucide-react";
import type { FormEvent } from "react";
import { cn } from "../class-names";
import { Button } from "../components/button";
import { StatusPill } from "../status/status-pill";
import type { BoardCard, BoardColumn } from "./board-markdown";

type BoardColumnLaneProps = {
  column: BoardColumn;
  colIndex: number;
  totalColumns: number;
  taskMap: Map<string, TaskListRow>;
  selectedCardId: string | null;
  adding: boolean;
  newTitle: string;
  onStartAdd: () => void;
  onCancelAdd: () => void;
  onNewTitle: (v: string) => void;
  onSubmitAdd: (e: FormEvent) => void;
  onSelectCard: (cardId: string) => void;
  onMoveCard: (cardId: string, delta: -1 | 1) => void;
};

/** One Liquid Glass Kanban lane with inline card creation and quick left/right moves. */
export function BoardColumnLane(props: BoardColumnLaneProps) {
  return (
    <section
      aria-label={props.column.title}
      className="glass-list flex min-h-0 flex-col gap-2.5 rounded-2xl border border-border p-3"
    >
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2">
          <h3 className="font-semibold text-[13px] text-foreground">{props.column.title}</h3>
          <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] text-muted-foreground">
            {props.column.cards.length}
          </span>
        </div>
        <button
          type="button"
          aria-label={`Add card to ${props.column.title}`}
          onClick={props.onStartAdd}
          className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <Plus className="size-3.5" />
        </button>
      </div>

      {props.adding && (
        <form
          onSubmit={props.onSubmitAdd}
          className="glass-card flex flex-col gap-2 rounded-xl border border-border p-2.5"
        >
          <input
            type="text"
            value={props.newTitle}
            onChange={(e) => props.onNewTitle(e.target.value)}
            placeholder="Card title…"
            aria-label="New card title"
            className="w-full bg-transparent text-[12.5px] outline-none placeholder:text-muted-foreground"
          />
          <div className="flex justify-end gap-1.5">
            <Button size="sm" variant="ghost" type="button" onClick={props.onCancelAdd}>
              Cancel
            </Button>
            <Button size="sm" type="submit" disabled={props.newTitle.trim() === ""}>
              Add
            </Button>
          </div>
        </form>
      )}

      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
        {props.column.cards.map((card) => (
          <CardTile
            key={card.id}
            card={card}
            linked={card.taskId === null ? null : (props.taskMap.get(card.taskId) ?? null)}
            selected={props.selectedCardId === card.id}
            canLeft={props.colIndex > 0}
            canRight={props.colIndex < props.totalColumns - 1}
            onSelect={() => props.onSelectCard(card.id)}
            onMove={(delta) => props.onMoveCard(card.id, delta)}
          />
        ))}
      </div>
    </section>
  );
}

function CardTile(props: {
  card: BoardCard;
  linked: TaskListRow | null;
  selected: boolean;
  canLeft: boolean;
  canRight: boolean;
  onSelect: () => void;
  onMove: (delta: -1 | 1) => void;
}) {
  const { card, linked } = props;
  return (
    <div
      className={cn(
        "glass-card flex flex-col gap-2 rounded-xl border border-border p-3 text-left transition-colors",
        props.selected && "glass-card-active",
      )}
    >
      <button type="button" onClick={props.onSelect} className="text-left">
        <p className="font-medium text-[13px] leading-snug text-foreground">{card.title}</p>
        {card.note !== "" && (
          <p className="mt-1 line-clamp-2 text-muted-foreground text-xs">{card.note}</p>
        )}
      </button>
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        {linked !== null && <StatusPill status={linked.status} />}
        {linked === null && card.taskId !== null && (
          <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-muted-foreground type-mono">
            <Terminal className="size-2.5" />
            {card.taskId}
          </span>
        )}
        {card.botName !== null && (
          <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-muted-foreground">
            <Bot className="size-2.5" />
            {card.botName}
          </span>
        )}
        {card.pr !== null && (
          <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-muted-foreground type-mono">
            <GitPullRequest className="size-2.5" />
            {card.pr}
          </span>
        )}
        <span className="flex-1" />
        {props.canLeft && (
          <button
            type="button"
            aria-label="Move card left"
            onClick={() => props.onMove(-1)}
            className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <ArrowLeft className="size-3" />
          </button>
        )}
        {props.canRight && (
          <button
            type="button"
            aria-label="Move card right"
            onClick={() => props.onMove(1)}
            className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <ArrowRight className="size-3" />
          </button>
        )}
      </div>
    </div>
  );
}
