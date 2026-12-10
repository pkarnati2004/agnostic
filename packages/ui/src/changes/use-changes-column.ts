import { useState } from "react";
import { readPanelOpen, writePanelOpen } from "./panel-open";

/** Whether the Changes column is open, remembered across loads, and whose Create PR dialog is up. */
export function useChangesColumn() {
  const [open, setOpen] = useState(() => readPanelOpen(localStorage, window.innerWidth));
  const [prFor, setPrFor] = useState<string | null>(null);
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
  return { open, toggle, prFor, setPrFor, askForPr };
}
