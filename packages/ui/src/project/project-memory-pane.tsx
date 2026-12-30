import type { RepoListRow } from "@agnostic/core";
import type { DaemonClient } from "@agnostic/core/browser";
import { FilePlus, Kanban } from "lucide-react";
import { type FormEvent, useState } from "react";
import { defaultBoardMarkdown } from "../boards/board-markdown";
import { Button } from "../components/button";
import { MemoryFileView } from "../memory/memory-file-view";
import { useMemoryFiles } from "../memory/use-memory-files";
import { FailureNotice } from "../notice/failure-notice";
import type { SettingsSectionId } from "../settings/settings-sections";

type ProjectMemoryPaneProps = {
  repo: RepoListRow;
  client: DaemonClient;
  onSettings: (section: SettingsSectionId) => void;
};

/** Project folder view inside Memory (`projects/<repo>/...` and legacy `projects/<repo>.md`). */
export function ProjectMemoryPane({ repo, client, onSettings }: ProjectMemoryPaneProps) {
  const memory = useMemoryFiles(client);
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [docName, setDocName] = useState("");
  const [busy, setBusy] = useState(false);

  const prefix = `projects/${repo.name}/`;
  const flatPath = `projects/${repo.name}.md`;
  const notSet = memory.error?.code === "memory-not-set";
  const all = memory.files?.files ?? [];
  const projectFiles = all.filter((f) => f.path.startsWith(prefix) || f.path === flatPath);
  const shown =
    selected !== null && projectFiles.some((f) => f.path === selected)
      ? selected
      : (projectFiles[0]?.path ?? null);

  const createFile = (path: string, text: string) => {
    setBusy(true);
    client
      .writeMemoryFile({ path, text, modifiedAt: null })
      .then(() => {
        setSelected(path);
        setCreating(false);
        setDocName("");
        memory.refresh();
      })
      .catch(() => undefined)
      .finally(() => setBusy(false));
  };

  const submitDoc = (event: FormEvent) => {
    event.preventDefault();
    const slug = docName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, "-")
      .replace(/^-|-$/g, "");
    if (slug === "") {
      return;
    }
    const target = `${prefix}${slug}.md`;
    createFile(target, `# ${docName.trim()}\n\n`);
  };

  if (notSet) {
    return (
      <div className="flex flex-col items-start gap-3 p-6 text-muted-foreground text-sm">
        <p>No memory folder configured yet.</p>
        <Button size="sm" onClick={() => onSettings("memory")}>
          Open Memory settings
        </Button>
      </div>
    );
  }
  if (memory.error !== null) {
    return <FailureNotice error={memory.error} />;
  }

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <div className="flex w-68 shrink-0 flex-col border-border border-r">
        <div className="flex flex-wrap items-center gap-1.5 border-border border-b p-2.5">
          <Button size="sm" variant="outline" onClick={() => setCreating(!creating)}>
            <FilePlus />
            New doc
          </Button>
          {!projectFiles.some((f) => f.path === `${prefix}board.md`) && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => createFile(`${prefix}board.md`, defaultBoardMarkdown(repo.name))}
            >
              <Kanban />
              New board
            </Button>
          )}
        </div>
        {creating && (
          <form onSubmit={submitDoc} className="flex flex-col gap-2 border-border border-b p-2.5">
            <input
              type="text"
              value={docName}
              onChange={(e) => setDocName(e.target.value)}
              placeholder="architecture, context, notes…"
              aria-label="New document name"
              className="rounded-lg border border-border bg-background/70 px-2.5 py-1 text-xs outline-none focus:ring-1 focus:ring-ring"
            />
            <div className="flex justify-end gap-1.5">
              <Button size="sm" variant="ghost" type="button" onClick={() => setCreating(false)}>
                Cancel
              </Button>
              <Button size="sm" type="submit" disabled={busy || docName.trim() === ""}>
                Create
              </Button>
            </div>
          </form>
        )}
        <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-2">
          {projectFiles.length === 0 && (
            <p className="p-2 text-muted-foreground text-xs">
              No docs in <span className="type-mono">{prefix}</span> yet. Create{" "}
              <span className="type-mono">context.md</span> to give agents persistent notes.
            </p>
          )}
          {projectFiles.map((file) => (
            <button
              key={file.path}
              type="button"
              onClick={() => setSelected(file.path)}
              className={
                file.path === shown
                  ? "glass-card-active truncate rounded-lg px-2.5 py-1.5 text-left text-xs type-mono"
                  : "truncate rounded-lg px-2.5 py-1.5 text-left text-muted-foreground text-xs hover:bg-accent hover:text-foreground type-mono"
              }
            >
              {file.path.startsWith(prefix) ? file.path.slice(prefix.length) : file.path}
            </button>
          ))}
        </div>
      </div>

      {shown !== null && memory.files !== null ? (
        <MemoryFileView
          client={client}
          root={memory.files.root}
          path={shown}
          reload={memory.answers}
          onSaved={memory.refresh}
        />
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <p className="text-muted-foreground text-sm">
            Create <span className="type-mono">{prefix}context.md</span> for {repo.name} context.
          </p>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => createFile(`${prefix}context.md`, `# ${repo.name} Context\n\n`)}
          >
            <FilePlus />
            Create context.md
          </Button>
        </div>
      )}
    </div>
  );
}
