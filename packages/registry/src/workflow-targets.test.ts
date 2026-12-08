import { describe, expect, it } from "vitest";
import { workflowTargets } from "./workflow-targets.js";

describe("workflowTargets", () => {
  it("lists the one harness with an agent and command layout", () => {
    expect(workflowTargets()).toEqual([
      { harness: "claude-code", agentsDir: ".claude/agents", commandsDir: ".claude/commands" },
    ]);
  });

  it("gives every target its own dirs, so no two rows plan a write to one file", () => {
    const targets = workflowTargets();
    for (const key of ["agentsDir", "commandsDir"] as const) {
      const dirs = targets.map((target) => target[key]);
      expect(new Set(dirs).size).toBe(dirs.length);
    }
  });
});
