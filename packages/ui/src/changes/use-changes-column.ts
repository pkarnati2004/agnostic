import { useState } from "react";
import type { ChangesRead } from "./changes-panel";
import { readPanelOpen, writePanelOpen } from "./panel-open";

/**
 * Whether the Changes column is open, remembered across loads, whose Create PR dialog is up, and the
 * column's last read of the tab in front.
 */
export function useChangesColumn(activeId: string | null) {
  const [open, setOpen] = useState(() => readPanelOpen(localStorage, window.innerWidth));
  const [prFor, setPrFor] = useState<string | null>(null);
  // The last Changes read, kept with the task it was about: the palette needs the count and only
  // the panel fetches it, so a task the panel has not read yet has none.
  const [read, setRead] = useState<ChangesRead | null>(null);
  const ownRead = read !== null && read.taskId === activeId ? read : null;
  const toggle = () => {
    writePanelOpen(localStorage, !open);
    setOpen(!open);
  };
  // The pull request is opened in the Changes column, so asking for one opens the column first.
  const askForPr = (taskId: string) => {
    writePanelOpen(localStorage, true);
    setOpen(true);
    setPrFor(taskId);
  };
  return { open, toggle, prFor, setPrFor, askForPr, ownRead, setRead };
}

export type ChangesColumnState = ReturnType<typeof useChangesColumn>;
