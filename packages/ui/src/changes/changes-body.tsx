import type { ChangesResponse } from "@agnostic/core";
import { Check } from "lucide-react";
import { useState } from "react";
import { cn } from "../class-names";
import { DiffView } from "../diff/diff-view";
import { FileList } from "./file-list";
import {
  EmptyLine,
  FailedLine,
  FolderLine,
  LoadingLine,
  LoadingPatch,
  MergedLine,
  type PanelView,
} from "./panel-state";
import type { Changes } from "./use-changes";

type PanelBodyProps = {
  view: PanelView;
  changes: Changes;
  viewed: ReadonlySet<string>;
  onToggleViewed: (path: string) => void;
  onCommentLine: (location: string, comment: string) => void;
};

export function PanelBody({
  view,
  changes,
  viewed,
  onToggleViewed,
  onCommentLine,
}: PanelBodyProps) {
  switch (view.kind) {
    case "loading":
      return <LoadingLine />;
    case "folder":
      return <FolderLine error={view.error} />;
    case "failed":
      return <FailedLine error={view.error} />;
    case "changes":
      return (
        <ChangesBody
          response={view.response}
          changes={changes}
          viewed={viewed}
          onToggleViewed={onToggleViewed}
          onCommentLine={onCommentLine}
        />
      );
  }
}

function ChangesBody({
  response,
  changes,
  viewed,
  onToggleViewed,
  onCommentLine,
}: Omit<PanelBodyProps, "view"> & { response: ChangesResponse }) {
  const [filter, setFilter] = useState<"all" | "uncommitted">("all");
  const [wrap, setWrap] = useState(true);

  if (response.files.length === 0) {
    const base = response.base.ref;
    return response.merged ? <MergedLine base={base} /> : <EmptyLine base={base} />;
  }
  const uncommitted = response.files.filter((file) => file.state !== "committed");
  const visible = filter === "uncommitted" && uncommitted.length > 0 ? uncommitted : response.files;
  const selectedPath = changes.selected;
  const isViewed = selectedPath !== null && viewed.has(selectedPath);

  return (
    <>
      {uncommitted.length > 0 && uncommitted.length < response.files.length && (
        <div className="glass-divider flex shrink-0 items-center gap-1 border-b px-3 py-1.5 text-[11px]">
          <button
            type="button"
            onClick={() => setFilter("all")}
            className={cn(
              "rounded-full px-2.5 py-0.5 font-medium",
              filter === "all" ? "glass-card-active text-foreground" : "text-muted-foreground",
            )}
          >
            All ({response.files.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter("uncommitted")}
            className={cn(
              "rounded-full px-2.5 py-0.5 font-medium",
              filter === "uncommitted"
                ? "glass-card-active text-foreground"
                : "text-[var(--warning)]",
            )}
          >
            Uncommitted ({uncommitted.length})
          </button>
        </div>
      )}
      <FileList files={visible} selected={selectedPath} viewed={viewed} onSelect={changes.select} />
      {selectedPath !== null && (
        <div className="glass-divider flex shrink-0 items-center justify-between gap-2 border-b px-3.5 py-1.5 text-xs">
          <span className="min-w-0 truncate text-muted-foreground type-mono">{selectedPath}</span>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setWrap(!wrap)}
              className="glass-pill rounded-full px-2 py-0.5 text-[11px] text-muted-foreground hover:text-foreground"
            >
              {wrap ? "Wrap: on" : "Wrap: off"}
            </button>
            <button
              type="button"
              aria-pressed={isViewed}
              onClick={() => onToggleViewed(selectedPath)}
              className="glass-pill inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium text-foreground hover:opacity-90"
            >
              <Check className="size-3" />
              {isViewed ? "Viewed" : "Mark viewed"}
            </button>
          </div>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-auto">
        <Patch changes={changes} wrap={wrap} onCommentLine={onCommentLine} />
      </div>
    </>
  );
}

function Patch({
  changes,
  wrap,
  onCommentLine,
}: {
  changes: Changes;
  wrap: boolean;
  onCommentLine: (location: string, comment: string) => void;
}) {
  const { patch, selected } = changes;
  if (patch === null || patch.path !== selected) {
    return <LoadingPatch />;
  }
  if ("error" in patch) {
    return <FailedLine error={patch.error} />;
  }
  return (
    <DiffView patch={patch.patch} path={patch.path} wrap={wrap} onCommentLine={onCommentLine} />
  );
}
