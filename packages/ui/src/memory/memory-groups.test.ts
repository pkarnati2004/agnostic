import type { MemoryFile } from "@agnostic/core";
import { describe, expect, it } from "vitest";
import { SIX } from "./memory-fixture";
import { groupFiles } from "./memory-groups";

describe("groupFiles", () => {
  it("orders the five groups and labels them", () => {
    const groups = groupFiles(SIX.files);
    expect(groups.map((group) => group.label)).toEqual([
      "Inbox",
      "Projects",
      "Bots",
      "Skills",
      "Root",
    ]);
    expect(groups[0]?.files.map((file) => file.path)).toEqual(["inbox/a.md", "inbox/sub/b.md"]);
  });

  it("groups on the daemon's folder, not the path, and keeps its order within a group", () => {
    const at = "2026-12-10T08:00:00.000Z";
    const files: MemoryFile[] = [
      { path: "z.md", folder: "inbox", size: 1, modifiedAt: at },
      { path: "inbox/a.md", folder: "root", size: 1, modifiedAt: at },
    ];
    const groups = groupFiles(files);
    expect(groups.map((group) => [group.folder, group.files.map((file) => file.path)])).toEqual([
      ["inbox", ["z.md"]],
      ["root", ["inbox/a.md"]],
    ]);
  });

  it("leaves out a group with no file, and answers nothing for no files", () => {
    expect(groupFiles(SIX.files.slice(0, 1)).map((group) => group.folder)).toEqual(["inbox"]);
    expect(groupFiles([])).toEqual([]);
  });
});
