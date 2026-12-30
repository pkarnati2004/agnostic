export type BoardCard = {
  id: string;
  title: string;
  done: boolean;
  note: string;
  taskId: string | null;
  botName: string | null;
  pr: string | null;
};

export type BoardColumn = {
  id: string;
  title: string;
  cards: BoardCard[];
};

export type BoardDoc = {
  title: string;
  columns: BoardColumn[];
};

const DEFAULT_COLUMNS = ["Backlog", "In Progress", "Needs You", "Done"] as const;
const CARD_RE = /^\s*-\s+\[([ xX])\]\s+(.+)$/;
const META_RE = /\s*<!--\s*(.*?)\s*-->\s*$/;

/** True for `board.md`, `projects/<repo>/board.md`, or `boards/<name>.md`. */
export function isBoardPath(path: string): boolean {
  return /(^|\/)board\.md$/i.test(path) || /(^|\/)boards\/[^/]+\.md$/i.test(path);
}

/** Starter Markdown for a new project board. */
export function defaultBoardMarkdown(projectName: string): string {
  return [
    `# ${projectName} Board`,
    "",
    "## Backlog",
    "- [ ] Capture the next milestone or bug fix",
    "",
    "## In Progress",
    "",
    "## Needs You",
    "",
    "## Done",
    "",
  ].join("\n");
}

/** Parses a plain Markdown board (`# Title`, `## Column`, `- [ ] Card <!-- meta -->`). */
export function parseBoardMarkdown(text: string): BoardDoc {
  const lines = text.split(/\r?\n/);
  let title = "Board";
  const columns: BoardColumn[] = [];
  let currentColumn: BoardColumn | null = null;
  let currentCard: BoardCard | null = null;
  let seq = 0;

  for (const raw of lines) {
    const trimmed = raw.trim();
    if (trimmed.startsWith("# ") && columns.length === 0 && title === "Board") {
      title = trimmed.slice(2).trim() || "Board";
      continue;
    }
    if (trimmed.startsWith("## ")) {
      const colTitle = trimmed.slice(3).trim() || "Untitled";
      currentColumn = { id: slugify(colTitle, columns.length), title: colTitle, cards: [] };
      columns.push(currentColumn);
      currentCard = null;
      continue;
    }
    const cardMatch = CARD_RE.exec(raw);
    if (cardMatch !== null) {
      if (currentColumn === null) {
        currentColumn = { id: "backlog", title: "Backlog", cards: [] };
        columns.push(currentColumn);
      }
      seq += 1;
      currentCard = parseCardLine(seq, cardMatch[1] !== " ", cardMatch[2] ?? "");
      currentColumn.cards.push(currentCard);
      continue;
    }
    if (currentCard !== null && /^\s{2,}\S/.test(raw)) {
      currentCard.note = currentCard.note === "" ? trimmed : `${currentCard.note}\n${trimmed}`;
    }
  }

  if (columns.length === 0) {
    for (const [index, col] of DEFAULT_COLUMNS.entries()) {
      columns.push({ id: slugify(col, index), title: col, cards: [] });
    }
  }
  return { title, columns };
}

/** Serializes a board back into clean, human-editable Markdown. */
export function serializeBoardMarkdown(doc: BoardDoc): string {
  const out: string[] = [`# ${doc.title.trim() || "Board"}`, ""];
  for (const column of doc.columns) {
    out.push(`## ${column.title.trim() || "Column"}`);
    for (const card of column.cards) {
      const check = card.done ? "x" : " ";
      const meta = formatMeta(card);
      const suffix = meta === "" ? "" : ` <!-- ${meta} -->`;
      out.push(`- [${check}] ${card.title.trim()}${suffix}`);
      for (const line of card.note.split(/\r?\n/)) {
        if (line.trim() !== "") {
          out.push(`  ${line.trim()}`);
        }
      }
    }
    out.push("");
  }
  return `${out.join("\n").trimEnd()}\n`;
}

function parseCardLine(seq: number, done: boolean, body: string): BoardCard {
  const metaMatch = META_RE.exec(body);
  const title = (metaMatch === null ? body : body.slice(0, metaMatch.index)).trim();
  const meta = parseMeta(metaMatch?.[1] ?? "");
  return {
    id: `card-${seq}`,
    title,
    done,
    note: "",
    taskId: meta.taskId,
    botName: meta.botName,
    pr: meta.pr,
  };
}

function parseMeta(raw: string): {
  taskId: string | null;
  botName: string | null;
  pr: string | null;
} {
  let taskId: string | null = null;
  let botName: string | null = null;
  let pr: string | null = null;
  for (const token of raw.split(/\s+/)) {
    if (token.startsWith("task:")) {
      taskId = token.slice(5) || null;
    } else if (token.startsWith("bot:")) {
      botName = token.slice(4) || null;
    } else if (token.startsWith("pr:")) {
      pr = token.slice(3) || null;
    }
  }
  return { taskId, botName, pr };
}

function formatMeta(card: BoardCard): string {
  const parts: string[] = [];
  if (card.taskId !== null && card.taskId.trim() !== "") {
    parts.push(`task:${card.taskId.trim()}`);
  }
  if (card.botName !== null && card.botName.trim() !== "") {
    parts.push(`bot:${card.botName.trim()}`);
  }
  if (card.pr !== null && card.pr.trim() !== "") {
    parts.push(`pr:${card.pr.trim()}`);
  }
  return parts.join(" ");
}

function slugify(title: string, index: number): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return slug === "" ? `col-${index}` : `${slug}-${index}`;
}
