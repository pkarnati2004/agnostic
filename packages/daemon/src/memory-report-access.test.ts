import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type AgnosticPaths, agnosticPaths } from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { memoryReport } from "./memory-report.js";

let dir: string;
let paths: AgnosticPaths;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "agn-memory-access-"));
  paths = agnosticPaths(join(dir, "state"));
  await mkdir(paths.home, { recursive: true });
});

afterEach(async () => {
  await chmod(join(dir, "locked"), 0o755).catch(() => undefined);
  await rm(dir, { recursive: true, force: true });
});

describe("memoryReport access", () => {
  it("answers present for a folder with mode 000, since stat needs only the parent", async () => {
    const root = join(dir, "locked");
    await mkdir(root);
    await chmod(root, 0o000);
    await writeFile(paths.config, `memory:\n  path: ${root}\n`, "utf8");
    expect(await memoryReport({ paths })).toEqual({ path: root, present: true });
  });

  it("answers not present, not a rejection, when the parent folder is unreadable", async () => {
    const locked = join(dir, "locked");
    await mkdir(join(locked, "memory"), { recursive: true });
    await chmod(locked, 0o000);
    const root = join(locked, "memory");
    await writeFile(paths.config, `memory:\n  path: ${root}\n`, "utf8");
    expect(await memoryReport({ paths })).toEqual({ path: root, present: false });
  });

  it("answers not present when a parent segment is a file", async () => {
    const file = join(dir, "a-file");
    await writeFile(file, "x", "utf8");
    const root = join(file, "memory");
    await writeFile(paths.config, `memory:\n  path: ${root}\n`, "utf8");
    expect(await memoryReport({ paths })).toEqual({ path: root, present: false });
  });
});
