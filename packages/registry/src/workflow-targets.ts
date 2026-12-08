import type { WorkflowTarget } from "@agnostic/core";
import { harnesses } from "./harness-list.js";

/** Every harness `agn sync` compiles `.ag/workflows/` for, in registry order. */
export function workflowTargets(): WorkflowTarget[] {
  return harnesses.flatMap((definition) =>
    definition.workflowFiles === null
      ? []
      : [{ harness: definition.id, ...definition.workflowFiles }],
  );
}
