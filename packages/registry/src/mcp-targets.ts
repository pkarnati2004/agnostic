import type { HarnessId, McpTargetFile } from "@agnostic/core";
import type { McpRunDelivery } from "./harness-definition.js";
import { harnesses } from "./harness-list.js";

/** Every file `agn sync` compiles `.ag/mcp.yaml` into, in registry order. */
export function mcpTargets(): McpTargetFile[] {
  return harnesses.flatMap((definition) =>
    definition.mcp === null ? [] : [{ harness: definition.id, ...definition.mcp }],
  );
}

/** Every harness that can take per-run MCP connections from `~/.agnostic/mcp.yaml`. */
export function mcpRunTargets(): { harness: HarnessId; delivery: McpRunDelivery }[] {
  return harnesses.flatMap((definition) =>
    definition.mcpRun === null ? [] : [{ harness: definition.id, delivery: definition.mcpRun }],
  );
}
