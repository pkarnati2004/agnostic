import type { MemoryFile } from "@agnostic/core";
import type { DaemonClient } from "@agnostic/core/browser";
import { RefreshCw } from "lucide-react";
import { type ReactNode, useState } from "react";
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
  const notSet = memory.error?.code === "memory-not-set";
  const files = notSet ? null : memory.files;
  const shown = files === null ? null : shownPath(files.files, picked);

  return (
    <div className={active ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
      <Heading root={files?.root ?? null} onRefresh={notSet ? null : memory.refresh} />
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

/** The tab's name, the folder it reads, and Refresh while there is a folder to read. */
function Heading({ root, onRefresh }: { root: string | null; onRefresh: (() => void) | null }) {
  return (
    <div className="flex shrink-0 items-center gap-3 border-border border-b px-4 py-2.5">
      <h2 className="font-semibold text-[15px]">Memory</h2>
      <span className="min-w-0 flex-1 truncate text-muted-foreground text-[12px] type-mono">
        {root ?? ""}
      </span>
      {onRefresh !== null && (
        <Button size="sm" variant="ghost" onClick={onRefresh}>
          <RefreshCw />
          Refresh
        </Button>
      )}
    </div>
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
