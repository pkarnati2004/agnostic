import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LaunchRequest } from "@agnostic/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchSession } from "./launch.js";
import { createTestTmux, type TestTmux, waitFor } from "./test-tmux.js";

let tmux: TestTmux;

beforeAll(async () => {
  tmux = await createTestTmux();
});

afterAll(async () => {
  await tmux.cleanup();
});

describe("launchSession secretEnv integration", () => {
  it("delivers secretEnv to the pane via update-environment without polluting the global env", async () => {
    const cwdA = await mkdtemp(join(tmpdir(), "agn-sec-a-"));
    const cwdB = await mkdtemp(join(tmpdir(), "agn-sec-b-"));
    const outA = join(cwdA, "out.txt");
    const outB = join(cwdB, "out.txt");

    const reqA: LaunchRequest = {
      taskId: "secatask01",
      cwd: cwdA,
      command: {
        command: "/bin/sh",
        args: ["-c", `printf 'A=%s B=%s' "$AGN_SECRET_A" "$AGN_SECRET_B" > '${outA}'; sleep 10`],
        env: { ...tmux.env },
        secretEnv: { AGN_SECRET_A: "val-alpha" },
        promptAfterStart: null,
      },
    };
    const reqB: LaunchRequest = {
      taskId: "secbtask02",
      cwd: cwdB,
      command: {
        command: "/bin/sh",
        args: ["-c", `printf 'A=%s B=%s' "$AGN_SECRET_A" "$AGN_SECRET_B" > '${outB}'; sleep 10`],
        env: { ...tmux.env },
        secretEnv: { AGN_SECRET_B: "val-beta" },
        promptAfterStart: null,
      },
    };

    await launchSession(tmux.client, tmux.paths.sessions, reqA);
    await launchSession(tmux.client, tmux.paths.sessions, reqB);

    await waitFor(
      "pane A wrote env",
      async () => (await readFile(outA, "utf8").catch(() => "")) !== "",
    );
    await waitFor(
      "pane B wrote env",
      async () => (await readFile(outB, "utf8").catch(() => "")) !== "",
    );

    expect(await readFile(outA, "utf8")).toBe("A=val-alpha B=");
    expect(await readFile(outB, "utf8")).toBe("A= B=val-beta");

    const globalEnv = await tmux.client.run(["show-environment", "-g"]);
    expect(globalEnv.stdout).not.toContain("val-alpha");
    expect(globalEnv.stdout).not.toContain("val-beta");
  });
});
