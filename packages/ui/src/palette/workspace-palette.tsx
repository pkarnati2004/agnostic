import type { RunTaskRequest, Task } from "@agnostic/core";
import type { DaemonClient } from "@agnostic/core/browser";
import { useCallback } from "react";
import { CommandPalette } from "./command-palette";
import type { PaletteContext, PaletteHandlers } from "./palette-commands";
import { usePaletteShortcut } from "./palette-shortcut";

type WorkspacePaletteProps = {
  client: DaemonClient;
  context: Omit<PaletteContext, "query">;
  handlers: Omit<PaletteHandlers, "recommend">;
  onStarted: (task: Task) => void;
  /** The page owns the state, because the sidebar's Search row opens the palette too. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/** The palette as the page wires it: the shortcut that opens it and the two calls it makes. */
export function WorkspacePalette({ client, onStarted, ...props }: WorkspacePaletteProps) {
  const { open, onOpenChange } = props;
  usePaletteShortcut(useCallback(() => onOpenChange(!open), [open, onOpenChange]));

  // No signal to abort with: the palette asks once, on Enter, rather than on every keystroke.
  const recommend = useCallback(
    async (repoId: string, prompt: string) => {
      const answer = await client.recommend(
        { repoId, prompt, dryRun: true },
        new AbortController().signal,
      );
      return answer.recommendation;
    },
    [client],
  );

  const runOn = useCallback(
    async (repoId: string, body: RunTaskRequest) => {
      onStarted((await client.runTask(repoId, body)).task);
    },
    [client, onStarted],
  );

  return (
    <CommandPalette
      open={open}
      onOpenChange={onOpenChange}
      context={props.context}
      handlers={props.handlers}
      recommend={recommend}
      runOn={runOn}
    />
  );
}
