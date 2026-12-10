import type { ProcessOptions, spawn } from "@agnostic/core";
import { describe, expect, it } from "vitest";
import { openInEditor } from "./open-editor.js";
import { createTestContext } from "./test-context.js";

type Spawned = { command: string; args: string[]; opts: ProcessOptions };

/** `exit` is what the fake editor does: a code it resolves with, or a rejection like execa's. */
function cli(env: Record<string, string>, exit: number | Error = 0, tty = true) {
  const spawned: Spawned[] = [];
  const fakeSpawn = ((command: string, args: string[] = [], opts: ProcessOptions = {}) => {
    spawned.push({ command, args, opts });
    const answer =
      typeof exit === "number" ? Promise.resolve({ exitCode: exit }) : Promise.reject(exit);
    return answer as unknown as ReturnType<typeof spawn>;
  }) as typeof spawn;
  // The fixture's stdin is a terminal only when the test hands it lines.
  const test = createTestContext({ env, spawn: fakeSpawn, ...(tty ? { stdin: [] } : {}) });
  return { ...test, spawned };
}

describe("openInEditor", () => {
  it("prefers $VISUAL over $EDITOR", async () => {
    const { ctx, spawned } = cli({ VISUAL: "vim", EDITOR: "nano" });
    expect(await openInEditor(ctx, "/m/bots/daily.md")).toBe("vim");
    expect(spawned).toEqual([
      { command: "vim", args: ["/m/bots/daily.md"], opts: { stdio: "inherit" } },
    ]);
  });

  it("splits an editor with arguments into argv", async () => {
    const { ctx, spawned } = cli({ EDITOR: "code --wait" });
    expect(await openInEditor(ctx, "/m/bots/daily.md")).toBe("code --wait");
    expect(spawned.map((s) => [s.command, ...s.args])).toEqual([
      ["code", "--wait", "/m/bots/daily.md"],
    ]);
  });

  it("opens nothing when no one is at the terminal", async () => {
    const { ctx, spawned, err } = cli({ EDITOR: "vim" }, 0, false);
    expect(await openInEditor(ctx, "/m/bots/daily.md")).toBeNull();
    expect(spawned).toEqual([]);
    expect(err).toEqual([]);
  });

  it("opens nothing when no editor is set", async () => {
    const { ctx, spawned } = cli({});
    expect(await openInEditor(ctx, "/m/bots/daily.md")).toBeNull();
    expect(spawned).toEqual([]);
  });

  it("says why when the editor will not start", async () => {
    const { ctx, err } = cli({ EDITOR: "nosuch" }, new Error("spawn nosuch ENOENT"));
    expect(await openInEditor(ctx, "/m/bots/daily.md")).toBeNull();
    expect(err).toEqual(["could not start nosuch: spawn nosuch ENOENT"]);
  });

  it("says why when the editor exits non-zero", async () => {
    const { ctx, err } = cli({ EDITOR: "vim" }, 1);
    expect(await openInEditor(ctx, "/m/bots/daily.md")).toBeNull();
    expect(err).toEqual(["could not start vim: exited with code 1"]);
  });
});
