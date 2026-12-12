import type { MemoryFile } from "@agnostic/core";
import { cn } from "../class-names";
import { formatElapsed } from "../time/elapsed";
import { groupFiles } from "./memory-groups";

type MemoryFileListProps = {
  files: MemoryFile[];
  selected: string | null;
  now: number;
  onSelect: (path: string) => void;
};

/** The folder's Markdown files under their group headings, each with how long ago it changed. */
export function MemoryFileList({ files, selected, now, onSelect }: MemoryFileListProps) {
  return (
    <nav aria-label="Memory files" className="flex flex-col gap-4 p-3">
      {groupFiles(files).map((group) => (
        <section key={group.folder} data-group={group.folder} className="flex flex-col gap-0.5">
          <h3 className="flex items-center gap-2 px-2 pb-1 text-muted-foreground type-meta">
            <span className="flex-1">{group.label}</span>
            <span data-count>{group.files.length}</span>
          </h3>
          {group.files.map((file) => (
            <button
              key={file.path}
              type="button"
              data-path={file.path}
              aria-current={file.path === selected ? "true" : undefined}
              title={file.path}
              onClick={() => onSelect(file.path)}
              className={cn(
                "flex items-center gap-2 rounded-[7px] px-2 py-[5px] text-left text-[12.5px]",
                "hover:bg-accent focus-visible:outline-none focus-visible:ring-2",
                "focus-visible:ring-ring",
                file.path === selected && "bg-accent",
              )}
            >
              <span className="min-w-0 flex-1 truncate type-mono">{file.path}</span>
              <span className="shrink-0 text-muted-foreground text-[11px]">
                {formatElapsed(file.modifiedAt, now)}
              </span>
            </button>
          ))}
        </section>
      ))}
    </nav>
  );
}
