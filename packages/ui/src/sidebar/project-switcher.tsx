import type { RepoListRow } from "@agnostic/core";
import { Check, ChevronDown, Folder, FolderPlus, LayoutGrid, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "../class-names";
import { RepoAvatar } from "../repo/repo-avatar";

export type ProjectScope = "all" | "none" | string;

type ProjectSwitcherProps = {
  repos: RepoListRow[];
  scope: ProjectScope;
  onScope: (scope: ProjectScope) => void;
  onOpenProject: (repoId: string) => void;
  onAddRepo: () => void;
};

/**
 * Single-project-at-a-time switcher popover (with All projects, No project, and Add project).
 * Keeps the sidebar focused on one repo while preserving a global view one click away.
 */
export function ProjectSwitcher(props: ProjectSwitcherProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const container = useRef<HTMLDivElement>(null);
  useOutsideClose(container, open, () => setOpen(false));

  const active = props.repos.filter((repo) => repo.status === "active" && repo.kind !== "home");
  if (active.length === 0) {
    return null;
  }
  const current = active.find((repo) => repo.id === props.scope) ?? null;
  const label =
    props.scope === "all"
      ? "All projects"
      : props.scope === "none"
        ? "No project"
        : (current?.name ?? "All projects");
  const filtered = filterRepos(active, query);

  return (
    <div ref={container} className="relative px-2 pt-2">
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-expanded={open}
          aria-label="Switch project"
          onClick={() => {
            setQuery("");
            setOpen(!open);
          }}
          className={cn(
            "glass-pill flex h-8 min-w-0 flex-1 items-center gap-2 rounded-xl px-2 text-left text-[12.5px] font-medium",
            "text-sidebar-foreground transition-colors hover:bg-sidebar-accent",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
          )}
        >
          <ScopeIcon scope={props.scope} repo={current} />
          <span className="min-w-0 flex-1 truncate">{label}</span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
        {current !== null && (
          <button
            type="button"
            title={`Open ${current.name} workspace`}
            aria-label={`Open ${current.name} workspace`}
            onClick={() => props.onOpenProject(current.id)}
            className="glass-pill flex size-8 shrink-0 items-center justify-center rounded-xl text-muted-foreground hover:text-foreground"
          >
            <LayoutGrid className="size-3.5" />
          </button>
        )}
      </div>
      {open && (
        <SwitcherPopover
          query={query}
          onQuery={setQuery}
          scope={props.scope}
          repos={filtered}
          onPick={(next) => {
            props.onScope(next);
            setOpen(false);
          }}
          onOpenProject={(id) => {
            props.onScope(id);
            props.onOpenProject(id);
            setOpen(false);
          }}
          onAddRepo={() => {
            setOpen(false);
            props.onAddRepo();
          }}
        />
      )}
    </div>
  );
}

type PopoverProps = {
  query: string;
  onQuery: (q: string) => void;
  scope: ProjectScope;
  repos: RepoListRow[];
  onPick: (scope: ProjectScope) => void;
  onOpenProject: (repoId: string) => void;
  onAddRepo: () => void;
};

function SwitcherPopover(props: PopoverProps) {
  return (
    <div
      role="menu"
      aria-label="Projects"
      className="glass-popover absolute top-11 right-2 left-2 z-40 flex flex-col gap-1 rounded-2xl border border-border p-1.5"
    >
      <div className="flex items-center gap-1.5 border-border border-b px-2 pb-1.5">
        <Search className="size-3.5 shrink-0 text-muted-foreground" />
        <input
          type="text"
          value={props.query}
          onChange={(e) => props.onQuery(e.target.value)}
          placeholder="Search projects…"
          aria-label="Search projects"
          className="min-w-0 flex-1 bg-transparent text-[12.5px] outline-none placeholder:text-muted-foreground"
        />
      </div>
      <MenuButton
        label="Add project"
        active={false}
        icon={<FolderPlus className="size-3.5 text-muted-foreground" />}
        onClick={props.onAddRepo}
      />
      <MenuButton
        label="All projects"
        active={props.scope === "all"}
        icon={<LayoutGrid className="size-3.5 text-muted-foreground" />}
        onClick={() => props.onPick("all")}
      />
      <div className="max-h-52 overflow-y-auto">
        {props.repos.map((repo) => {
          const active = props.scope === repo.id;
          return (
            <div
              key={repo.id}
              className={cn(
                "flex items-center gap-1 rounded-xl px-2 py-1.5 text-[12.5px]",
                active
                  ? "glass-card-active text-foreground"
                  : "text-sidebar-foreground hover:bg-sidebar-accent",
              )}
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => props.onPick(repo.id)}
                className="flex min-w-0 flex-1 items-center gap-2 text-left"
              >
                <RepoAvatar name={repo.name} className="size-4 text-[10px]" />
                <span className="min-w-0 flex-1 truncate">{repo.name}</span>
                {active && <Check className="size-3.5 shrink-0 text-ring" />}
              </button>
              <button
                type="button"
                onClick={() => props.onOpenProject(repo.id)}
                className="shrink-0 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-background hover:text-foreground"
              >
                Open
              </button>
            </div>
          );
        })}
      </div>
      <MenuButton
        label="No project"
        active={props.scope === "none"}
        icon={<Folder className="size-3.5 text-muted-foreground" />}
        onClick={() => props.onPick("none")}
      />
    </div>
  );
}

function MenuButton(props: {
  label: string;
  active: boolean;
  icon: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={props.onClick}
      className={cn(
        "flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left text-[12.5px]",
        props.active
          ? "glass-card-active font-medium text-foreground"
          : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground",
      )}
    >
      {props.icon}
      <span className="min-w-0 flex-1 truncate">{props.label}</span>
      {props.active && <Check className="size-3.5 shrink-0 text-ring" />}
    </button>
  );
}

function ScopeIcon({ scope, repo }: { scope: ProjectScope; repo: RepoListRow | null }) {
  if (repo !== null) {
    return <RepoAvatar name={repo.name} className="size-4 text-[10px]" />;
  }
  return scope === "none" ? (
    <Folder className="size-3.5 shrink-0 text-muted-foreground" />
  ) : (
    <LayoutGrid className="size-3.5 shrink-0 text-muted-foreground" />
  );
}

function filterRepos(repos: RepoListRow[], query: string): RepoListRow[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") {
    return repos;
  }
  return repos.filter(
    (repo) => repo.name.toLowerCase().includes(needle) || repo.path.toLowerCase().includes(needle),
  );
}

function useOutsideClose(
  ref: React.RefObject<HTMLDivElement | null>,
  open: boolean,
  onClose: () => void,
): void {
  useEffect(() => {
    if (!open) {
      return;
    }
    const onDown = (event: MouseEvent) => {
      if (ref.current !== null && !ref.current.contains(event.target as Node)) {
        onClose();
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [ref, open, onClose]);
}
