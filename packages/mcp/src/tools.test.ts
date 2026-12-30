import { describe, expect, it } from "vitest";
import { findTool, tools } from "./tools.js";

const READ = [
  "agn_status",
  "agn_task",
  "agn_wait",
  "agn_recommend",
  "agn_usage",
  "agn_profiles",
  "agn_queue",
];
const WRITE = ["agn_run", "agn_handoff", "agn_stop", "agn_resume", "agn_bot_run"];

describe("the tool list", () => {
  it("holds the seven read tools first, then the five write tools", () => {
    expect(tools.map((tool) => tool.name)).toEqual([...READ, ...WRITE]);
  });

  it("marks the read tools and only those", () => {
    expect(tools.filter((tool) => tool.readOnly).map((tool) => tool.name)).toEqual(READ);
  });

  it("names every tool the way a client requires", () => {
    for (const tool of tools) {
      expect(tool.name).toMatch(/^[a-z0-9_]+$/);
    }
  });
});

describe("findTool", () => {
  it("finds a tool by name and answers null for anything else", () => {
    expect(findTool("agn_run")?.name).toBe("agn_run");
    expect(findTool("agn_clean")).toBeNull();
    expect(findTool("")).toBeNull();
  });

  it("looks only in the list it is given", () => {
    const readOnly = tools.filter((tool) => tool.readOnly);
    expect(findTool("agn_status", readOnly)?.name).toBe("agn_status");
    expect(findTool("agn_run", readOnly)).toBeNull();
  });
});
