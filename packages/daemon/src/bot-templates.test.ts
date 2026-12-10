import { join } from "node:path";
import {
  BOT_TEMPLATE_NAMES,
  BOT_TEMPLATES,
  type BotResponse,
  type BotTemplateName,
  type Task,
} from "@agnostic/core";
import { harnessDefinition } from "@agnostic/registry";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type BotFixture, createBotDaemon } from "./test-bot.js";

const FIRST_LINES: Record<BotTemplateName, string> = {
  "coding-lead": "You are the coding lead for this repo.",
  "daily-brief": "Write the user's daily brief.",
  "inbox-sorter": "Sort the memory inbox.",
};

let fx: BotFixture;

beforeAll(async () => {
  fx = await createBotDaemon();
});
afterAll(() => fx.close());

/** The argv the fake saw is the row's one-shot form at its default permission, nothing relaxed. */
async function expectDefaultArgv(task: Task): Promise<void> {
  const harness = task.profileId.split(":")[0] ?? "";
  const form = harnessDefinition(harness).headlessRun;
  expect(form, `${harness} has no one-shot form`).toBeDefined();
  const argv = (await fx.seen(task.id, "argv.txt")).trim().split("\n");
  expect(argv).toEqual(expect.arrayContaining(form?.permission.default ?? []));
  expect(argv.some((arg) => arg.includes("--dangerously"))).toBe(false);
}

async function runToDone(name: BotTemplateName, body: Record<string, unknown> = {}) {
  const task = await fx.started(name, body);
  const done = await fx.settled(task.id, "done");
  await expectDefaultArgv(done);
  return { task: done, prompt: await fx.seen(task.id, "prompt.txt") };
}

describe("the starter bots", () => {
  it("each is written by POST /bots at one run at a time and the default permission mode", async () => {
    for (const name of BOT_TEMPLATE_NAMES) {
      const response = await fx.daemon.request("/bots", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, text: BOT_TEMPLATES[name] }),
      });
      expect(response.status).toBe(201);
      const { bot } = (await response.json()) as BotResponse;
      expect(bot.limits).toMatchObject({ maxRunning: 1, permissionMode: "default" });
    }
  });

  for (const name of ["daily-brief", "inbox-sorter"] as const) {
    it(`${name} runs as written to done with its instructions, Memory and the rules line`, async () => {
      const { task, prompt } = await runToDone(name);
      expect(await fx.record(task.id)).toMatchObject({ status: "done", needed: [] });
      expect(prompt).toContain(`## Instructions\n\n${FIRST_LINES[name]}`);
      expect(prompt).toContain("## Memory");
      expect(prompt).toContain(join(fx.memory, "inbox"));
      expect(prompt).toContain("Do not push or open a pull request.");
    });
  }

  it("coding-lead runs to done in a repo with Spec and Before you finish", async () => {
    const repo = await fx.daemon.addRepo();
    const { prompt } = await runToDone("coding-lead", {
      repo: repo.id,
      prompt: "add a README line",
    });
    expect(prompt).toContain(`## Instructions\n\n${FIRST_LINES["coding-lead"]}`);
    expect(prompt).toContain("## Spec\n\nadd a README line");
    expect(prompt).toContain("## Before you finish");
  });

  it("coding-lead with no repo still starts and settles done", async () => {
    const { prompt } = await runToDone("coding-lead");
    expect(prompt).not.toContain("## Before you finish");
  });
});
