import { describe, expect, it } from "vitest";
import { defaultMemoryPath, memoryAccess, memoryPaths, projectMemoryFile } from "./memory-paths.js";

describe("memory paths", () => {
  it("names the four entries init knows and the projects folder under the root", () => {
    expect(memoryPaths("/m")).toEqual({
      root: "/m",
      inbox: "/m/inbox",
      bots: "/m/bots",
      skills: "/m/skills",
      projects: "/m/projects",
      readme: "/m/README.md",
    });
  });

  it("lets a run read the whole folder and write only under inbox", () => {
    expect(memoryAccess("/m")).toEqual({ readable: "/m", writable: "/m/inbox" });
  });

  it("keys a repo's notes on its name", () => {
    expect(projectMemoryFile("/m", "x")).toBe("/m/projects/x.md");
    expect(projectMemoryFile("/m", "my.app")).toBe("/m/projects/my.app.md");
  });

  it("refuses a name that would leave projects/", () => {
    for (const name of ["a/b", "a\\b", "..", ".", ""]) {
      expect(projectMemoryFile("/m", name)).toBeNull();
    }
  });

  it("defaults to a visible folder in the home", () => {
    expect(defaultMemoryPath("/h")).toBe("/h/agnostic-memory");
  });

  it("normalizes a trailing slash on the root", () => {
    expect(memoryPaths("/m/").inbox).toBe("/m/inbox");
    expect(memoryAccess("/m/")).toEqual({ readable: "/m/", writable: "/m/inbox" });
    expect(projectMemoryFile("/m/", "x")).toBe("/m/projects/x.md");
    expect(defaultMemoryPath("/h/")).toBe("/h/agnostic-memory");
  });

  it("keeps a repo name with spaces or leading dots as one file name", () => {
    expect(projectMemoryFile("/m", "my app")).toBe("/m/projects/my app.md");
    expect(projectMemoryFile("/m", "..hidden")).toBe("/m/projects/..hidden.md");
  });
});
