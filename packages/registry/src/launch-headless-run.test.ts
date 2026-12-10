import { formatProfileId, type HarnessId, type Profile, type Route } from "@agnostic/core";
import { describe, expect, it } from "vitest";
import { harnessDefinition, harnesses } from "./harness-list.js";
import { headlessRunSpec, headlessRunTargets } from "./launch.js";

function profile(harness: HarnessId, model: string | null, route: Route): Profile {
  return {
    id: formatProfileId(harness, model, route),
    harness,
    model,
    route,
    billing: "unknown",
    available: true,
    evidence: "binary",
    tier: 1,
  };
}

const run = (p: Profile, permissionMode: "default" | "edits" | "full", env = {}) =>
  headlessRunSpec(p, { prompt: "go", env, permissionMode });

describe("headlessRunSpec", () => {
  it("adds the row's flags for each mode, then the model flag", () => {
    const claude = profile("claude-code", "haiku", "native");
    expect(run(claude, "default")).toMatchObject({
      command: "claude",
      args: ["-p", "--output-format", "json", "--model", "haiku"],
      env: {},
      input: "go",
    });
    expect(run(claude, "edits").args).toEqual([
      "-p",
      "--output-format",
      "json",
      "--permission-mode",
      "acceptEdits",
      "--model",
      "haiku",
    ]);
    expect(run(claude, "full").args).toContain("--dangerously-skip-permissions");
    const codex = profile("codex", "gpt-6-mini", "native");
    expect(run(codex, "default").args).toEqual([
      "exec",
      "--json",
      "--skip-git-repo-check",
      "-s",
      "read-only",
      "-m",
      "gpt-6-mini",
    ]);
    expect(run(codex, "edits").args).toContain("workspace-write");
  });

  it("adds the full flag for full mode, and nothing else in its place", () => {
    expect(run(profile("claude-code", null, "native"), "full").args).toEqual([
      "-p",
      "--output-format",
      "json",
      "--dangerously-skip-permissions",
    ]);
    expect(run(profile("codex", null, "native"), "full").args).toEqual([
      "exec",
      "--json",
      "--skip-git-repo-check",
      "--dangerously-bypass-approvals-and-sandbox",
    ]);
  });

  it("answers the binary and the prompt on stdin, never on argv", () => {
    const spec = headlessRunSpec(profile("codex", null, "native"), {
      prompt: "the whole prompt",
      env: {},
      permissionMode: "edits",
    });
    expect(spec).toMatchObject({ command: "codex", input: "the whole prompt" });
    expect(spec.args).not.toContain("the whole prompt");
    expect(spec.parse).toBe(harnessDefinition("codex").headlessRun?.parse);
  });

  it("never relaxes an approval setting below the mode asked for", () => {
    for (const harness of headlessRunTargets()) {
      const args = run(profile(harness, null, "native"), "default").args.join(" ");
      expect(args, harness).not.toContain("dangerously");
      expect(args, harness).not.toContain("acceptEdits");
    }
  });

  it("puts a worktree's trust argument before the subcommand", () => {
    const spec = headlessRunSpec(profile("codex", null, "native"), {
      prompt: "go",
      env: {},
      permissionMode: "default",
      worktreePath: "/w/t",
    });
    expect(spec.args[0]).toBe("-c");
    expect(spec.args.indexOf("exec")).toBeGreaterThan(0);
  });

  it("carries the route's env, as a launch does", () => {
    const gateway = profile("claude-code", "haiku", "anthropic-gateway");
    const spec = run(gateway, "default", { MOONSHOT_API_KEY: "k" });
    expect(spec.env).toMatchObject({ ANTHROPIC_AUTH_TOKEN: "k" });
  });

  it("refuses a row with no unattended form, and the local route, naming the rows that have one", () => {
    for (const p of [profile("pi", null, "native"), profile("codex", "qwen", "local")]) {
      expect(() => run(p, "default")).toThrowError(
        expect.objectContaining({
          code: "headless-run-unsupported",
          hint: expect.stringContaining("claude-code, codex"),
        }),
      );
    }
  });
});

describe("headlessRunTargets", () => {
  it("lists the rows with a one-shot run form, in registry order", () => {
    expect(headlessRunTargets()).toEqual(
      harnesses.filter((row) => row.headlessRun !== null).map((row) => row.id),
    );
    expect(headlessRunTargets()).toEqual(["claude-code", "codex"]);
  });
});
