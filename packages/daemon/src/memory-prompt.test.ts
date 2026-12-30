import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type AgnosticPaths, agnosticPaths, type Repo } from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DaemonContext } from "./app.js";
import { memoryPromptInput } from "./memory-prompt.js";

let dir: string;
let paths: AgnosticPaths;
let ctx: DaemonContext;
let root: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "agn-memory-prompt-"));
  paths = agnosticPaths(join(dir, "state"));
  ctx = { paths } as unknown as DaemonContext;
  root = join(dir, "memory");
});

afterEach(() => rm(dir, { recursive: true, force: true }));

function repo(name: string): Repo {
  return {
    id: "r7k2m4pqrs",
    path: "/work/app",
    kind: "git",
    name,
    addedAt: "2026-12-01T00:00:00.000Z",
    status: "active",
  };
}

async function setPath(path: string): Promise<void> {
  await mkdir(paths.home, { recursive: true });
  await writeFile(paths.config, `memory:\n  path: ${path}\n`);
}

describe("memoryPromptInput", () => {
  it("is null when config.yaml sets no memory folder", async () => {
    expect(await memoryPromptInput(ctx, repo("app"))).toBeNull();
  });

  it("is null when the folder is set and not on disk", async () => {
    await setPath(root);
    expect(await memoryPromptInput(ctx, repo("app"))).toBeNull();
  });

  it("names the folder and its inbox when the repo has no notes file", async () => {
    await setPath(root);
    await mkdir(root);
    expect(await memoryPromptInput(ctx, repo("app"))).toEqual({
      root,
      inbox: join(root, "inbox"),
      project: null,
    });
  });

  it("reads the repo's notes file verbatim", async () => {
    await setPath(root);
    const file = join(root, "projects", "app.md");
    await mkdir(join(root, "projects"), { recursive: true });
    await writeFile(file, "# app\n\n  indented, trailing  \n\n");
    expect((await memoryPromptInput(ctx, repo("app")))?.project).toEqual({
      file,
      body: "# app\n\n  indented, trailing  \n\n",
    });
  });

  it("prefers projects/<repo>/context.md over flat projects/<repo>.md", async () => {
    await setPath(root);
    const flat = join(root, "projects", "app.md");
    const folderContext = join(root, "projects", "app", "context.md");
    await mkdir(join(root, "projects", "app"), { recursive: true });
    await writeFile(flat, "legacy");
    await writeFile(folderContext, "# app folder context\n");
    expect((await memoryPromptInput(ctx, repo("app")))?.project).toEqual({
      file: folderContext,
      body: "# app folder context\n",
    });
  });

  it("reads no notes for a repo name that would leave projects/", async () => {
    await setPath(root);
    await mkdir(join(root, "projects"), { recursive: true });
    await writeFile(join(root, "secret.md"), "outside");
    expect((await memoryPromptInput(ctx, repo("../secret")))?.project).toBeNull();
  });

  it("is null when the configured path is a file", async () => {
    await mkdir(dir, { recursive: true });
    await writeFile(root, "not a folder");
    await setPath(root);
    expect(await memoryPromptInput(ctx, repo("app"))).toBeNull();
  });

  it("finds no notes when the projects file is absent for this repo", async () => {
    await setPath(root);
    await mkdir(join(root, "projects"), { recursive: true });
    await writeFile(join(root, "projects", "other.md"), "other\n");
    expect((await memoryPromptInput(ctx, repo("app")))?.project).toBeNull();
  });

  it("finds no notes when the repo's notes path is a directory", async () => {
    await setPath(root);
    await mkdir(join(root, "projects", "app.md"), { recursive: true });
    expect((await memoryPromptInput(ctx, repo("app")))?.project).toBeNull();
  });

  it("throws the config error when config.yaml cannot be read", async () => {
    await mkdir(paths.home, { recursive: true });
    await writeFile(paths.config, "memory:\n  path: relative/x\n");
    await expect(memoryPromptInput(ctx, repo("app"))).rejects.toMatchObject({
      code: "ag-file-invalid",
    });
  });
});
