import type { ConfigResponse, MachineConfig, MemoryInitRequest, MemoryWrite } from "@agnostic/core";
import { describe, expect, it } from "vitest";
import { createTestContext } from "../test-context.js";
import { memoryCommand } from "./memory.js";

function initCli(writes: MemoryWrite[], previous: string | null) {
  const asked: MemoryInitRequest[] = [];
  const test = createTestContext({
    client: {
      memoryInit: (body) => {
        asked.push(body);
        return Promise.resolve({ path: body.path ?? "/home/agnostic-memory", writes, previous });
      },
    },
    cwd: "/work",
  });
  return { ...test, asked };
}

function pathCli(path: string | null) {
  const config = { memory: { path } } as MachineConfig;
  const response: ConfigResponse = { config, file: "/h/.agnostic/config.yaml" };
  return createTestContext({ client: { config: () => Promise.resolve(response) } });
}

const run = (test: ReturnType<typeof createTestContext>, args: string[]) =>
  memoryCommand(test.ctx).parseAsync(args, { from: "user" });

describe("agn memory init", () => {
  it("resolves the path against the current directory and prints one line per write", async () => {
    const test = initCli(
      [
        { file: "/work/notes", action: "kept" },
        { file: "/work/notes/bots", action: "created" },
      ],
      null,
    );
    await run(test, ["init", "notes"]);
    expect(test.asked).toEqual([{ path: "/work/notes" }]);
    expect(test.out).toEqual([
      "kept /work/notes",
      "created /work/notes/bots",
      "memory path: /work/notes",
    ]);
  });

  it("sends no path when none is given, so the daemon picks the default", async () => {
    const test = initCli([], null);
    await run(test, ["init"]);
    expect(test.asked).toEqual([{}]);
  });

  it("says which folder it replaced, and nothing when it is the same one", async () => {
    const moved = initCli([], "/old");
    await run(moved, ["init", "/new"]);
    expect(moved.out).toEqual(["memory path: /new (was /old)"]);

    const same = initCli([], "/new");
    await run(same, ["init", "/new"]);
    expect(same.out).toEqual(["memory path: /new"]);
  });

  it("prints the response with --json", async () => {
    const test = initCli([{ file: "/m", action: "created" }], null);
    test.ctx.json = true;
    await run(test, ["init", "/m"]);
    expect(JSON.parse(test.out.join("\n"))).toEqual({
      path: "/m",
      writes: [{ file: "/m", action: "created" }],
      previous: null,
    });
  });
});

describe("agn memory path", () => {
  it("prints the folder when one is set", async () => {
    const test = pathCli("/m");
    await run(test, ["path"]);
    expect(test.out).toEqual(["/m"]);
    expect(test.ctx.exitCode).toBe(0);
  });

  it("exits 1 with the next step on stderr when none is set", async () => {
    const test = pathCli(null);
    await run(test, ["path"]);
    expect(test.out).toEqual([]);
    expect(test.err).toEqual(["agn: no memory folder set", "  hint: run agn memory init [path]"]);
    expect(test.ctx.exitCode).toBe(1);
  });

  it("prints the path, or null, with --json", async () => {
    const set = pathCli("/m");
    set.ctx.json = true;
    await run(set, ["path"]);
    expect(JSON.parse(set.out.join("\n"))).toEqual({ path: "/m" });

    const unset = pathCli(null);
    unset.ctx.json = true;
    await run(unset, ["path"]);
    expect(JSON.parse(unset.out.join("\n"))).toEqual({ path: null });
    expect(unset.ctx.exitCode).toBe(1);
  });
});
