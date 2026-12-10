import { describe, expect, it } from "vitest";
import { runMain } from "../program.js";
import { ARGV, cli, refusal, run } from "./bot-fixture.js";

describe("agn bot run", () => {
  it("prints the task, its run directory and where the result goes", async () => {
    const test = cli();
    await test.parse(["run", "daily", "hello", "--permission", "edits", "--skip-tests"]);
    expect(test.seen.runs).toEqual([{ prompt: "hello", permissionMode: "edits", skipTests: true }]);
    expect(test.out).toEqual([
      "started w2n7k4vxyz daily: hello",
      "run:      /home/.agnostic/runs/w2n7k4vxyz",
      "result:   agn status w2n7k4vxyz; result.md in the run directory",
    ]);
    expect(test.seen.spawned).toEqual([]);
  });

  it("resolves --repo to an id and prints the worktree and branch", async () => {
    const inRepo = {
      ...run,
      worktreePath: "/home/.agnostic/worktrees/r7k2m4pqrs/w2n7k4vxyz",
      branch: "agn/daily",
    };
    const test = cli({
      runBot: (_name, body) => {
        test.seen.runs.push(body);
        return Promise.resolve({ task: inRepo, attach: null });
      },
    });
    await test.parse(["run", "daily", "--repo", "api", "--ignore-budget"]);
    expect(test.seen.runs).toEqual([{ repo: "r7k2m4pqrs", ignoreBudget: true }]);
    expect(test.out.slice(2, 4)).toEqual([
      "worktree: /home/.agnostic/worktrees/r7k2m4pqrs/w2n7k4vxyz",
      "branch:   agn/daily",
    ]);
  });

  it("refuses a --repo no repo answers to, before asking for a run", async () => {
    const test = cli();
    await expect(test.parse(["run", "daily", "--repo", "nope"])).rejects.toMatchObject({
      code: "repo-not-resolved",
    });
    expect(test.seen.runs).toEqual([]);
  });

  it("hands the terminal over for --attach and exits with tmux's code", async () => {
    const test = cli({
      runBot: (_name, body) => {
        test.seen.runs.push(body);
        return Promise.resolve({ task: run, attach: { kind: "tmux", argv: ARGV } });
      },
    });
    await test.parse(["run", "daily", "--attach"]);
    expect(test.seen.runs).toEqual([{ attach: true }]);
    expect(test.out.at(-1)).toBe("attach:   agn attach w2n7k4vxyz");
    expect(test.seen.spawned).toEqual([ARGV]);
    expect(test.ctx.exitCode).toBe(0);
  });

  it("prints the response with --json and hands nothing over", async () => {
    const response = { task: run, attach: { kind: "tmux" as const, argv: ARGV } };
    const test = cli({ runBot: () => Promise.resolve(response) });
    test.ctx.json = true;
    await test.parse(["run", "daily", "--attach"]);
    expect(JSON.parse(test.out.join("\n"))).toEqual(response);
    expect(test.seen.spawned).toEqual([]);
  });

  it("refuses a permission mode agn does not have as a usage error", async () => {
    const test = cli();
    expect(
      await runMain(["node", "agn", "bot", "run", "daily", "--permission", "root"], test.ctx),
    ).toBe(2);
    expect(test.seen.runs).toEqual([]);
  });
});

describe("agn resume on an unattended run that is still working", () => {
  it("prints the daemon's message and its hint", async () => {
    const hint = "Run `agn stop w2n7k4vxyz` first, or wait for it to end `waiting`.";
    const test = cli({
      resumeTask: () =>
        Promise.reject(
          refusal("task w2n7k4vxyz is running unattended", "task-running-unattended", 409, hint),
        ),
    });
    expect(await runMain(["node", "agn", "resume", "w2n7k4vxyz"], test.ctx)).toBe(1);
    expect(test.err).toEqual(["agn: task w2n7k4vxyz is running unattended", `  hint: ${hint}`]);
  });
});
