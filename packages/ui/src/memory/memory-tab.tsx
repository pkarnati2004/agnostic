import type { MemoryFile } from "@agnostic/core";
import type { DaemonApiError, DaemonClient } from "@agnostic/core/browser";
import { FilePlus, RefreshCw } from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import { asDaemonApiError } from "../api/error";
import { defaultBoardMarkdown, isBoardPath } from "../boards/board-markdown";
import { Button } from "../components/button";
import { FailureNotice } from "../notice/failure-notice";
import type { SettingsSectionId } from "../settings/settings-sections";
import { MemoryFileList } from "./memory-file-list";
import { MemoryFileView } from "./memory-file-view";
import { useMemoryFiles } from "./use-memory-files";

type MemoryTabProps = {
  client: DaemonClient;
  now: number;
  /** False hides the tab while keeping unsaved drafts mounted across tab switches. */
  active?: boolean;
  /** Opens Settings at a section: the empty state's way to set the folder up. */
  onSettings: (section: SettingsSectionId) => void;
};

/** The memory folder's Markdown files, listed left and edited/moved right. */
export function MemoryTab({ client, now, active = true, onSettings }: MemoryTabProps) {
  const memory = useMemoryFiles(client);
  const [picked, setPicked] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newPath, setNewPath] = useState("projects/");
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<DaemonApiError | null>(null);
  const notSet = memory.error?.code === "memory-not-set";
  const files = notSet ? null : memory.files;
  const shown = files === null ? null : shownPath(files.files, picked);

  const createFile = (event: FormEvent) => {
    event.preventDefault();
    const cleaned = newPath.trim().replace(/^\/+/, "");
    if (cleaned === "" || createBusy) {
      return;
    }
    const target = cleaned.endsWith(".md") ? cleaned : `${cleaned}.md`;
    const text = isBoardPath(target)
      ? defaultBoardMarkdown(target.split("/").slice(-2, -1)[0] ?? "Project")
      : `# ${target.split("/").pop()?.replace(/\.md$/, "") ?? "Note"}\n\n`;
    setCreateBusy(true);
    setCreateError(null);
    client
      .writeMemoryFile({ path: target, text, modifiedAt: null })
      .then(
        () => {
          setPicked(target);
          setCreating(false);
          setNewPath("projects/");
          memory.refresh();
        },
        (cause: unknown) => setCreateError(asDaemonApiError(cause)),
      )
      .finally(() => setCreateBusy(false));
  };

  return (
    <div className={active ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
      <Heading
        root={files?.root ?? null}
        onRefresh={notSet ? null : memory.refresh}
        onNewFile={files === null ? null : () => setCreating(!creating)}
      />
      {creating && (
        <NewFileBar
          value={newPath}
          busy={createBusy}
          onChange={setNewPath}
          onCancel={() => setCreating(false)}
          onSubmit={createFile}
        />
      )}
      {createError !== null && <FailureNotice error={createError} />}
      {memory.error !== null && !notSet && <FailureNotice error={memory.error} />}
      {notSet && (
        <Empty>
          <p>No memory folder yet</p>
          <Button size="sm" onClick={() => onSettings("memory")}>
            Open Settings
          </Button>
        </Empty>
      )}
      {files === null && memory.error === null && <Empty>Loading…</Empty>}
      {files !== null && files.files.length === 0 && (
        <Empty>
          <p>
            No Markdown files yet. Agents write to <span className="type-mono">inbox/</span>.
          </p>
        </Empty>
      )}
      {files !== null && shown !== null && (
        <div className="flex min-h-0 flex-1">
          <div className="w-72 shrink-0 overflow-y-auto border-border border-r">
            <MemoryFileList files={files.files} selected={shown} now={now} onSelect={setPicked} />
          </div>
          <MemoryFileView
            client={client}
            root={files.root}
            path={shown}
            reload={memory.answers}
            onSaved={memory.refresh}
            onMoved={(nextPath) => {
              setPicked(nextPath);
              memory.refresh();
            }}
          />
        </div>
      )}
    </div>
  );
}

/** The tab's name, the folder it reads, and New doc / Refresh while there is a folder to read. */
function Heading({
  root,
  onRefresh,
  onNewFile,
}: {
  root: string | null;
  onRefresh: (() => void) | null;
  onNewFile: (() => void) | null;
}) {
  return (
    <div className="flex shrink-0 items-center gap-2 border-border border-b px-4 py-2.5">
      <h2 className="font-semibold text-[15px]">Memory</h2>
      <span className="min-w-0 flex-1 truncate text-muted-foreground text-[12px] type-mono">
        {root ?? ""}
      </span>
      {onNewFile !== null && (
        <Button size="sm" variant="outline" onClick={onNewFile}>
          <FilePlus />
          New doc
        </Button>
      )}
      {onRefresh !== null && (
        <Button size="sm" variant="ghost" onClick={onRefresh}>
          <RefreshCw />
          Refresh
        </Button>
      )}
    </div>
  );
}

function NewFileBar(props: {
  value: string;
  busy: boolean;
  onChange: (v: string) => void;
  onCancel: () => void;
  onSubmit: (e: FormEvent) => void;
}) {
  return (
    <form
      onSubmit={props.onSubmit}
      className="flex shrink-0 flex-wrap items-center gap-2 border-border border-b bg-background/40 px-4 py-2"
    >
      <input
        type="text"
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        placeholder="projects/petal/board.md or projects/petal/context.md"
        aria-label="New memory file path"
        className="min-w-64 flex-1 rounded-lg border border-border bg-background/70 px-2.5 py-1 text-xs outline-none focus:ring-1 focus:ring-ring type-mono"
      />
      <Button size="sm" type="submit" disabled={props.busy || props.value.trim() === ""}>
        Create file
      </Button>
      <Button size="sm" variant="ghost" type="button" onClick={props.onCancel}>
        Cancel
      </Button>
    </form>
  );
}

/** The file the user picked while the list still has it, else the first inbox file, else the first. */
function shownPath(files: MemoryFile[], picked: string | null): string | null {
  if (picked !== null && files.some((file) => file.path === picked)) {
    return picked;
  }
  return (files.find((file) => file.folder === "inbox") ?? files[0])?.path ?? null;
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3 p-6 text-muted-foreground text-sm">
      {children}
    </div>
  );
}
