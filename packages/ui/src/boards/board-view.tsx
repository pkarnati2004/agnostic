import type { BotRow, TaskListRow } from "@agnostic/core";
import { FileText } from "lucide-react";
import { type FormEvent, useMemo, useState } from "react";
import { Button } from "../components/button";
import { BoardCardDrawer } from "./board-card-drawer";
import { BoardColumnLane } from "./board-column-lane";
import {
  type BoardCard,
  type BoardDoc,
  parseBoardMarkdown,
  serializeBoardMarkdown,
} from "./board-markdown";

type BoardViewProps = {
  markdown: string;
  path: string;
  saving?: boolean;
  tasks?: TaskListRow[];
  bots?: BotRow[];
  onSave: (nextMarkdown: string) => void;
  onViewMarkdown?: () => void;
  onOpenTask?: (taskId: string) => void;
  onOpenBot?: (botName: string) => void;
  onStartTask?: (prompt: string) => void;
};

/** Interactive Liquid Glass Kanban board backed directly by a plain Markdown file. */
export function BoardView(props: BoardViewProps) {
  const doc = useMemo(() => parseBoardMarkdown(props.markdown), [props.markdown]);
  const [addingTo, setAddingTo] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [selected, setSelected] = useState<{ columnId: string; cardId: string } | null>(null);

  const tasks = props.tasks ?? [];
  const bots = props.bots ?? [];
  const taskMap = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks]);

  const commitDoc = (next: BoardDoc) => {
    props.onSave(serializeBoardMarkdown(next));
  };

  const addCard = (event: FormEvent, columnId: string) => {
    event.preventDefault();
    const title = newTitle.trim();
    if (title === "") {
      return;
    }
    commitDoc(appendCard(doc, columnId, title));
    setNewTitle("");
    setAddingTo(null);
  };

  const moveCard = (fromIndex: number, cardId: string, delta: -1 | 1) => {
    const next = shiftCard(doc, fromIndex, cardId, delta);
    if (next !== null) {
      commitDoc(next);
    }
  };

  const saveSelectedCard = (nextCard: BoardCard, nextColumnId: string) => {
    if (selected === null) {
      return;
    }
    commitDoc(updateCard(doc, selected.cardId, nextCard, nextColumnId));
    setSelected(null);
  };

  const removeSelectedCard = () => {
    if (selected === null) {
      return;
    }
    commitDoc({
      ...doc,
      columns: doc.columns.map((col) => ({
        ...col,
        cards: col.cards.filter((c) => c.id !== selected.cardId),
      })),
    });
    setSelected(null);
  };

  const selectedColumn =
    selected === null ? null : (doc.columns.find((c) => c.id === selected.columnId) ?? null);
  const selectedCard =
    selectedColumn === null
      ? null
      : (selectedColumn.cards.find((c) => c.id === selected?.cardId) ?? null);

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex shrink-0 items-center justify-between gap-3 border-border border-b px-5 py-3">
          <div className="min-w-0">
            <h2 className="type-serif truncate font-semibold text-[18px]">{doc.title}</h2>
            <p className="truncate text-muted-foreground text-xs type-mono">{props.path}</p>
          </div>
          <div className="flex items-center gap-2">
            {props.saving && <span className="text-muted-foreground text-xs">Saving…</span>}
            {props.onViewMarkdown !== undefined && (
              <Button size="sm" variant="outline" onClick={props.onViewMarkdown}>
                <FileText />
                View Markdown
              </Button>
            )}
          </div>
        </div>

        <div className="grid min-h-0 flex-1 auto-cols-[minmax(240px,1fr)] grid-flow-col gap-3 overflow-x-auto p-4">
          {doc.columns.map((column, colIndex) => (
            <BoardColumnLane
              key={column.id}
              column={column}
              colIndex={colIndex}
              totalColumns={doc.columns.length}
              taskMap={taskMap}
              selectedCardId={selected?.cardId ?? null}
              adding={addingTo === column.id}
              newTitle={newTitle}
              onStartAdd={() => {
                setNewTitle("");
                setAddingTo(column.id);
              }}
              onCancelAdd={() => setAddingTo(null)}
              onNewTitle={setNewTitle}
              onSubmitAdd={(e) => addCard(e, column.id)}
              onSelectCard={(cardId) => setSelected({ columnId: column.id, cardId })}
              onMoveCard={(cardId, delta) => moveCard(colIndex, cardId, delta)}
            />
          ))}
        </div>
      </div>

      {selectedCard !== null && selectedColumn !== null && (
        <BoardCardDrawer
          key={selectedCard.id}
          card={selectedCard}
          columnId={selectedColumn.id}
          columns={doc.columns}
          tasks={tasks}
          bots={bots}
          onSave={saveSelectedCard}
          onRemove={removeSelectedCard}
          onClose={() => setSelected(null)}
          onOpenTask={props.onOpenTask}
          onOpenBot={props.onOpenBot}
          onStartTask={props.onStartTask}
        />
      )}
    </div>
  );
}

function appendCard(doc: BoardDoc, columnId: string, title: string): BoardDoc {
  return {
    ...doc,
    columns: doc.columns.map((col) =>
      col.id === columnId
        ? {
            ...col,
            cards: [
              ...col.cards,
              {
                id: `new-${Date.now()}`,
                title,
                done: col.title.toLowerCase() === "done",
                note: "",
                taskId: null,
                botName: null,
                pr: null,
              },
            ],
          }
        : col,
    ),
  };
}

function shiftCard(
  doc: BoardDoc,
  fromIndex: number,
  cardId: string,
  delta: -1 | 1,
): BoardDoc | null {
  const toIndex = fromIndex + delta;
  if (toIndex < 0 || toIndex >= doc.columns.length) {
    return null;
  }
  const fromCol = doc.columns[fromIndex];
  const card = fromCol?.cards.find((c) => c.id === cardId);
  if (fromCol === undefined || card === undefined) {
    return null;
  }
  const targetCol = doc.columns[toIndex];
  const updated: BoardCard = { ...card, done: targetCol?.title.toLowerCase() === "done" };
  return {
    ...doc,
    columns: doc.columns.map((col, idx) => {
      if (idx === fromIndex) {
        return { ...col, cards: col.cards.filter((c) => c.id !== cardId) };
      }
      if (idx === toIndex) {
        return { ...col, cards: [...col.cards, updated] };
      }
      return col;
    }),
  };
}

function updateCard(
  doc: BoardDoc,
  cardId: string,
  nextCard: BoardCard,
  nextColumnId: string,
): BoardDoc {
  return {
    ...doc,
    columns: doc.columns.map((col) => {
      const without = col.cards.filter((c) => c.id !== cardId);
      if (col.id !== nextColumnId) {
        return { ...col, cards: without };
      }
      const exists = col.cards.some((c) => c.id === cardId);
      return {
        ...col,
        cards: exists
          ? col.cards.map((c) => (c.id === cardId ? nextCard : c))
          : [...without, nextCard],
      };
    }),
  };
}
