import type { ConfigResponse, MemoryInitRequest } from "@agnostic/core";
import type { DaemonApiError, DaemonClient } from "@agnostic/core/browser";
import { useEffect, useState } from "react";
import { asDaemonApiError } from "../api/error";
import { cn } from "../class-names";
import { Button } from "../components/button";
import { FIELD } from "../components/field-class";
import { FailureNotice } from "../notice/failure-notice";
import { CopyButton } from "./copy-button";
import { SettingsRow } from "./settings-row";

const CREATED_SHOWN_MS = 8_000;

type MemorySectionProps = {
  client: DaemonClient;
  /** `memory.path` from config.yaml; null until a folder is set. */
  path: string | null;
  /** The config read after an init, so the dialog and the page both name the new folder. */
  onConfig: (answer: ConfigResponse) => void;
};

/** Where the memory folder is, or the two ways to make one through `POST /memory/init`. */
export function MemorySection(props: MemorySectionProps) {
  const memory = useMemoryInit(props);
  const path = memory.path ?? props.path;
  return (
    <>
      <div className="mt-3.5 flex flex-col">
        <SettingsRow label="Memory folder" description="Bots and the Memory tab read this folder.">
          {path === null ? (
            <span className="text-muted-foreground">Not set</span>
          ) : (
            <span className="flex items-center gap-2">
              <span className="type-mono">{path}</span>
              <CopyButton text={path} label="Copy the memory folder path" />
            </span>
          )}
        </SettingsRow>
      </div>
      {path === null && <InitControls memory={memory} />}
      {memory.created.length > 0 && (
        <ul className="mt-3 flex flex-col gap-0.5 text-muted-foreground type-meta">
          {memory.created.map((file) => (
            <li key={file}>
              Created <span className="type-mono">{file}</span>
            </li>
          ))}
        </ul>
      )}
      {memory.failure !== null && (
        <FailureNotice error={memory.failure} className="mt-3 border-b-0 px-0" />
      )}
    </>
  );
}

function InitControls({ memory }: { memory: MemoryInit }) {
  const [folder, setFolder] = useState("");
  return (
    <div className="mt-4 flex flex-col gap-3">
      <span>
        <Button variant="outline" disabled={memory.busy} onClick={() => memory.init({})}>
          Create at ~/agnostic-memory
        </Button>
      </span>
      <span className="flex items-center gap-2">
        <input
          aria-label="Memory folder path"
          value={folder}
          placeholder="/Users/you/notes"
          onChange={(change) => setFolder(change.target.value)}
          className={cn(FIELD, "min-w-0 flex-1 type-mono")}
        />
        <Button
          variant="outline"
          disabled={memory.busy || folder.trim() === ""}
          onClick={() => memory.initAt(folder)}
        >
          Use this folder
        </Button>
      </span>
      {memory.problem !== null && (
        <p role="alert" className="text-destructive text-sm">
          {memory.problem}
        </p>
      )}
    </div>
  );
}

type MemoryInit = {
  /** The folder the last init answered, drawn before the page's config catches up. */
  path: string | null;
  busy: boolean;
  problem: string | null;
  failure: DaemonApiError | null;
  /** What the last init created, shown for a few seconds. */
  created: string[];
  init(body: MemoryInitRequest): void;
  initAt(text: string): void;
};

function useMemoryInit({ client, onConfig }: MemorySectionProps): MemoryInit {
  const [path, setPath] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [failure, setFailure] = useState<DaemonApiError | null>(null);
  const [created, setCreated] = useState<string[]>([]);
  // The lines go on their own, and the timer dies with the section.
  useEffect(() => {
    if (created.length === 0) {
      return;
    }
    const timer = setTimeout(() => setCreated([]), CREATED_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [created]);

  const fail = (cause: unknown) => {
    setBusy(false);
    setFailure(asDaemonApiError(cause));
  };
  const init = (body: MemoryInitRequest) => {
    setBusy(true);
    setProblem(null);
    setFailure(null);
    client
      .memoryInit(body)
      .then((response) => {
        setPath(response.path);
        setCreated(response.writes.filter((w) => w.action === "created").map((w) => w.file));
        return client.config();
      })
      .then((answer) => {
        setBusy(false);
        onConfig(answer);
      }, fail);
  };
  // The daemon refuses a relative path too; the page says so first, with the schema's words.
  // macOS and Linux only: Windows is out of scope.
  const initAt = (text: string) => {
    const folder = text.trim();
    if (!folder.startsWith("/")) {
      setProblem("must be an absolute path");
      return;
    }
    init({ path: folder });
  };
  return { path, busy, problem, failure, created, init, initAt };
}
