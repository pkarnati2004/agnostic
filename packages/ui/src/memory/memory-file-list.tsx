import type { MemoryFile } from "@agnostic/core";
import { Folder } from "lucide-react";
import { cn } from "../class-names";
import { formatElapsed } from "../time/elapsed";
import { groupFiles } from "./memory-groups";

type MemoryFileListProps = {
  files: MemoryFile[];
  selected: string | null;
  now: number;
  onSelect: (path: string) => void;
};

/**
 * The folder's Markdown files under their group headings, with nested `projects/<repo>/...`
 * files visually clustered by project subfolder.
 */
export function MemoryFileList({ files, selected, now, onSelect }: MemoryFileListProps) {
  return (
    <nav aria-label="Memory files" className="flex flex-col gap-4 p-3">
      {groupFiles(files).map((group) => (
        <section key={group.folder} data-group={group.folder} className="flex flex-col gap-0.5">
          <h3 className="flex items-center gap-2 px-2 pb-1 text-muted-foreground type-meta">
            <span className="flex-1">{group.label}</span>
            <span data-count>{group.files.length}</span>
          </h3>
          {group.folder === "projects" ? (
            <ProjectFileTree
              files={group.files}
              selected={selected}
              now={now}
              onSelect={onSelect}
            />
          ) : (
            group.files.map((file) => (
              <FileButton
                key={file.path}
                file={file}
                label={file.path}
                selected={file.path === selected}
                now={now}
                onSelect={onSelect}
              />
            ))
          )}
        </section>
      ))}
    </nav>
  );
}

function ProjectFileTree(props: {
  files: MemoryFile[];
  selected: string | null;
  now: number;
  onSelect: (path: string) => void;
}) {
  const { folders, flat } = partitionProjectFiles(props.files);
  return (
    <>
      {folders.map(([repo, items]) => (
        <div key={repo} className="mb-1 flex flex-col gap-0.5">
          <div className="flex items-center gap-1.5 px-2 pt-1 pb-0.5 text-muted-foreground text-[11.5px] font-medium">
            <Folder className="size-3 shrink-0" />
            <span className="truncate">{repo}/</span>
          </div>
          <div className="flex flex-col gap-0.5 pl-3">
            {items.map((file) => (
              <FileButton
                key={file.path}
                file={file}
                label={file.path.slice(`projects/${repo}/`.length)}
                selected={file.path === props.selected}
                now={props.now}
                onSelect={props.onSelect}
              />
            ))}
          </div>
        </div>
      ))}
      {flat.map((file) => (
        <FileButton
          key={file.path}
          file={file}
          label={file.path}
          selected={file.path === props.selected}
          now={props.now}
          onSelect={props.onSelect}
        />
      ))}
    </>
  );
}

function FileButton(props: {
  file: MemoryFile;
  label: string;
  selected: boolean;
  now: number;
  onSelect: (path: string) => void;
}) {
  return (
    <button
      type="button"
      data-path={props.file.path}
      aria-current={props.selected ? "true" : undefined}
      title={props.file.path}
      onClick={() => props.onSelect(props.file.path)}
      className={cn(
        "flex items-center gap-2 rounded-[7px] px-2 py-[5px] text-left text-[12.5px]",
        "hover:bg-accent focus-visible:outline-none focus-visible:ring-2",
        "focus-visible:ring-ring",
        props.selected && "bg-accent",
      )}
    >
      <span className="min-w-0 flex-1 truncate type-mono">{props.label}</span>
      <span className="shrink-0 text-muted-foreground text-[11px]">
        {formatElapsed(props.file.modifiedAt, props.now)}
      </span>
    </button>
  );
}

function partitionProjectFiles(files: MemoryFile[]): {
  folders: [string, MemoryFile[]][];
  flat: MemoryFile[];
} {
  const map = new Map<string, MemoryFile[]>();
  const flat: MemoryFile[] = [];
  for (const file of files) {
    const parts = file.path.split("/");
    if (parts.length >= 3 && parts[0] === "projects" && parts[1]) {
      const list = map.get(parts[1]) ?? [];
      list.push(file);
      map.set(parts[1], list);
    } else {
      flat.push(file);
    }
  }
  return { folders: [...map.entries()], flat };
}
