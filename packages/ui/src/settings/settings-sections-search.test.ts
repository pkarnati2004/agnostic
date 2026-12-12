import { expect, it } from "vitest";
import { filterSections } from "./settings-sections";

const ids = (query: string) => filterSections(query).map((section) => section.id);

it("finds Connections for mcp and connection, and Memory for memory", () => {
  expect(ids("mcp")).toEqual(["connections"]);
  expect(ids("connection")).toEqual(["connections"]);
  expect(ids("memory")).toEqual(["memory"]);
});
