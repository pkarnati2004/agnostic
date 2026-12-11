import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type AgnosticPaths, agnosticPaths } from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { memoryReport } from "./memory-report.js";

let dir: string;
let paths: AgnosticPaths;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "agn-memory-report-"));
  paths = agnosticPaths(join(dir, "state"));
  await mkdir(paths.home, { recursive: true });
});

afterEach(() => rm(dir, { recursive: true, force: true }));

async function setMemory(path: string): Promise<void> {
  await writeFile(paths.config, `memory:\n  path: ${path}\n`, "utf8");
}

describe("memoryReport", () => {
  it("answers no path when config.yaml names none", async () => {
    expect(await memoryReport({ paths })).toEqual({ path: null, present: false });
  });

  it("answers present for a directory", async () => {
    const root = join(dir, "memory");
    await mkdir(root);
    await setMemory(root);
    expect(await memoryReport({ paths })).toEqual({ path: root, present: true });
  });

  it("answers not present for a folder that is missing", async () => {
    const root = join(dir, "gone");
    await setMemory(root);
    expect(await memoryReport({ paths })).toEqual({ path: root, present: false });
  });

  it("answers not present for a file", async () => {
    const root = join(dir, "a-file");
    await writeFile(root, "not a folder", "utf8");
    await setMemory(root);
    expect(await memoryReport({ paths })).toEqual({ path: root, present: false });
  });
});
