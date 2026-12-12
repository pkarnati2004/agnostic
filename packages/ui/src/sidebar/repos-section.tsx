import { FolderPlus, Plus } from "lucide-react";
import { useState } from "react";
import type { RepoNotices } from "../repo/repo-notices";
import type { SidebarGroups } from "./group-tasks";
import { IconAction } from "./icon-action";
import { RepoSection } from "./repo-section";
import { SectionHeading } from "./section";

type ReposSectionProps = {
  groups: SidebarGroups;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onOpenCompare: (compareId: string) => void;
  onNewTask: () => void;
  onAddRepo: () => void;
  onCloseRepo: (repoId: string) => Promise<void>;
  onRemoveRepo: (repoId: string) => void;
  repoNotices: RepoNotices;
  expansion: RepoExpansion;
};

type RepoExpansion = ReturnType<typeof useRepoExpansion>;

/**
 * Which histories and compares are open. The sidebar holds it, so collapsing to the rail and back
 * keeps what was expanded.
 */
export function useRepoExpansion() {
  // Collapsed on every load: History is the part the page is not asking you to read.
  const [openHistory, setOpenHistory] = useState<ReadonlySet<string>>(new Set());
  // Only the compares the user has opened or closed by hand; the rest follow what they are doing.
  const [openCompares, setOpenCompares] = useState<ReadonlyMap<string, boolean>>(new Map());
  return {
    openHistory,
    toggleHistory: (repoId: string) => setOpenHistory(toggled(openHistory, repoId)),
    openCompares,
    toggleCompare: (compareId: string, expanded: boolean) =>
      setOpenCompares(new Map(openCompares).set(compareId, expanded)),
  };
}

/** The Repos heading and a section per open repo. */
export function ReposSection(props: ReposSectionProps) {
  const { groups, expansion } = props;
  return (
    <>
      {/* No heading with nothing under it: the centre is what offers the first repo. */}
      {groups.repos.length > 0 && (
        <div className="px-2 pt-4">
          <SectionHeading
            title="Repos"
            actions={
              <>
                <IconAction
                  label="New task"
                  tooltip="New task"
                  onClick={props.onNewTask}
                  className="size-6"
                >
                  <Plus />
                </IconAction>
                <IconAction
                  label="Add a repo"
                  tooltip="Add a repo"
                  onClick={props.onAddRepo}
                  className="size-6"
                >
                  <FolderPlus />
                </IconAction>
              </>
            }
          />
        </div>
      )}
      {groups.repos.map((group) => (
        <RepoSection
          key={group.repo.id}
          group={group}
          selectedId={props.selectedId}
          expanded={expansion.openHistory.has(group.repo.id)}
          notice={props.repoNotices[group.repo.id] ?? null}
          onToggle={expansion.toggleHistory}
          onSelect={props.onSelect}
          openCompares={expansion.openCompares}
          onToggleCompare={expansion.toggleCompare}
          onOpenCompare={props.onOpenCompare}
          onClose={props.onCloseRepo}
          onRemove={props.onRemoveRepo}
        />
      ))}
    </>
  );
}

function toggled(open: ReadonlySet<string>, repoId: string): ReadonlySet<string> {
  const next = new Set(open);
  if (!next.delete(repoId)) {
    next.add(repoId);
  }
  return next;
}
