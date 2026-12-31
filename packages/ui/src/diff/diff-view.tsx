import { Plus } from "lucide-react";
import { type FormEvent, useMemo, useState } from "react";
import {
  type DiffHunk,
  type DiffLine,
  type DiffLineKind,
  parseUnifiedDiff,
} from "./parse-unified-diff";

const ROW: Record<DiffLineKind, string> = {
  context: "text-muted-foreground",
  add: "bg-[var(--diff-add-bg)] text-[var(--diff-add-fg)]",
  del: "bg-[var(--diff-del-bg)] text-[var(--diff-del-fg)]",
  meta: "text-muted-foreground",
};

const MARKER: Record<DiffLineKind, string> = { context: " ", add: "+", del: "-", meta: " " };

const GUTTER = "w-10 select-none px-2 text-right align-top text-[var(--input)] tabular-nums";

type DiffViewProps = {
  patch: string;
  path: string;
  /** Soft-wrap long diff lines so they stay readable inside a docked drawer (default true). */
  wrap?: boolean;
  /** Optional handler to send a line-referenced comment back to the running agent. */
  onCommentLine?: (location: string, comment: string) => void;
};

/** One file's patch, unified, as git wrote it: with line wrapping and hover `+` comments. */
export function DiffView({ patch, path, wrap = true, onCommentLine }: DiffViewProps) {
  const parsed = useMemo(() => parseUnifiedDiff(patch), [patch]);
  const hunks = useMemo(() => hunkViews(parsed.hunks), [parsed]);
  const [commenting, setCommenting] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  if (parsed.binary) {
    return <Note>binary file, no diff</Note>;
  }
  if (hunks.length === 0) {
    return <Note>{`No changes in ${path}.`}</Note>;
  }

  const submitComment = (event: FormEvent, location: string) => {
    event.preventDefault();
    const text = draft.trim();
    if (text === "" || onCommentLine === undefined) {
      return;
    }
    onCommentLine(location, text);
    setDraft("");
    setCommenting(null);
  };

  return (
    <div className="overflow-x-auto">
      {hunks.map((hunk) => (
        <table key={hunk.key} className="w-full border-collapse font-mono text-xs leading-5">
          <tbody>
            <tr className="text-muted-foreground">
              <td colSpan={3} className="bg-sidebar px-2 py-0.5 whitespace-pre">
                {hunk.header}
              </td>
            </tr>
            {hunk.rows.map((row) => {
              const lineNo = row.line.newNo ?? row.line.oldNo;
              const location = lineNo === null ? path : `${path}:${lineNo}`;
              const rowKey = `${hunk.key}:${row.key}`;
              return (
                <DiffRow
                  key={row.key}
                  line={row.line}
                  wrap={wrap}
                  canComment={onCommentLine !== undefined && row.line.kind !== "meta"}
                  commenting={commenting === rowKey}
                  draft={draft}
                  onStartComment={() => {
                    setDraft("");
                    setCommenting(rowKey);
                  }}
                  onCancelComment={() => setCommenting(null)}
                  onDraft={setDraft}
                  onSubmit={(e) => submitComment(e, location)}
                />
              );
            })}
          </tbody>
        </table>
      ))}
    </div>
  );
}

type DiffRowProps = {
  line: DiffLine;
  wrap: boolean;
  canComment: boolean;
  commenting: boolean;
  draft: string;
  onStartComment: () => void;
  onCancelComment: () => void;
  onDraft: (text: string) => void;
  onSubmit: (event: FormEvent) => void;
};

function DiffRow(props: DiffRowProps) {
  const { line } = props;
  return (
    <>
      <tr className={`group ${ROW[line.kind]}`}>
        <td className={GUTTER}>{line.oldNo}</td>
        <td className={GUTTER}>{line.newNo}</td>
        <td
          className={
            props.wrap
              ? "relative w-full whitespace-pre-wrap break-words px-2 pr-7"
              : "relative w-full whitespace-pre px-2 pr-7"
          }
        >
          <span className="select-none">{MARKER[line.kind]}</span>
          {line.text}
          {props.canComment && (
            <button
              type="button"
              aria-label="Comment on line"
              title="Comment on this line"
              onClick={props.onStartComment}
              className="absolute top-0.5 right-1 inline-flex size-4 items-center justify-center rounded bg-secondary text-foreground opacity-0 transition-opacity hover:bg-primary hover:text-primary-foreground group-hover:opacity-100 focus-visible:opacity-100"
            >
              <Plus className="size-3" />
            </button>
          )}
        </td>
      </tr>
      {props.commenting && (
        <tr>
          <td colSpan={3} className="border-border border-y bg-background/80 px-3 py-2 font-sans">
            <form onSubmit={props.onSubmit} className="flex items-center gap-2">
              <input
                type="text"
                value={props.draft}
                onChange={(e) => props.onDraft(e.target.value)}
                placeholder="Ask the agent about this line…"
                aria-label="Line comment"
                className="min-w-0 flex-1 rounded-lg border border-border bg-background px-2.5 py-1 text-xs outline-none focus:ring-1 focus:ring-ring"
              />
              <button
                type="submit"
                disabled={props.draft.trim() === ""}
                className="rounded-lg bg-primary px-2.5 py-1 font-medium text-primary-foreground text-xs disabled:opacity-50"
              >
                Send
              </button>
              <button
                type="button"
                onClick={props.onCancelComment}
                className="rounded-lg px-2 py-1 text-muted-foreground text-xs hover:text-foreground"
              >
                Cancel
              </button>
            </form>
          </td>
        </tr>
      )}
    </>
  );
}

function Note({ children }: { children: string }) {
  return <p className="px-4 py-3 text-muted-foreground text-sm">{children}</p>;
}

type HunkView = { key: string; header: string; rows: { key: string; line: DiffLine }[] };

/** Row identity for React: two `\ No newline` markers in one hunk are otherwise identical. */
function hunkViews(hunks: DiffHunk[]): HunkView[] {
  return hunks.map((hunk, position) => ({
    key: `h${position}:${hunk.header}`,
    header: hunk.header,
    rows: hunk.lines.map((line, row) => ({ key: `r${row}:${line.kind}`, line })),
  }));
}
