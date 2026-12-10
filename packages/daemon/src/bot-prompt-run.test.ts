import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { newId, type Task } from "@agnostic/core";
import { afterEach, describe, expect, it } from "vitest";
import type { DaemonContext } from "./app.js";
import { launchPrompt } from "./launch-command.js";
import { type BotFixture, createBotDaemon } from "./test-bot.js";

let fx: BotFixture;
const warnings: string[] = [];

afterEach(async () => {
  warnings.length = 0;
  await fx.close();
});

const section = (prompt: string, heading: string) => prompt.split(`## ${heading}\n`)[1] ?? "";

describe("the prompt of a bot run", () => {
  it("carries the body verbatim under # Task, even a line that looks like a heading", async () => {
    fx = await createBotDaemon();
    const body = "Read the inbox.\n\n## Notes\n\nWrite one file.";
    await fx.writeBot("daily", `---\nprofile: claude-code\nallowPr: true\n---\n${body}\n`);
    const task = await fx.started("daily", { prompt: "today" });
    await fx.settled(task.id, "done");
    const prompt = await fx.seen(task.id, "prompt.txt");
    const headings = [...prompt.matchAll(/^## .*$/gm)].map((match) => match[0]);
    expect(prompt.startsWith("# Task ")).toBe(true);
    expect(headings.slice(0, 4)).toEqual(["## Instructions", "## Notes", "## Spec", "## Memory"]);
    expect(prompt).toContain(`## Instructions\n\n${body}\n\nDo not push.\n\n## Spec\n\ntoday`);
  });

  it("puts the rules line from the limits after the body, or none when both are allowed", async () => {
    fx = await createBotDaemon();
    await fx.writeBot(
      "daily",
      "---\nprofile: claude-code\nallowPush: true\nallowPr: true\n---\nGo.\n",
    );
    const task = await fx.started("daily");
    await fx.settled(task.id, "done");
    expect(section(await fx.seen(task.id, "prompt.txt"), "Instructions")).toMatch(
      /^\nGo\.\n\n## Spec/,
    );
  });

  it("names the memory root and inbox for a home run and reads no project note for it", async () => {
    fx = await createBotDaemon();
    await mkdir(join(fx.memory, "projects"), { recursive: true });
    await writeFile(join(fx.memory, "projects", "home.md"), "PROJECT-NOTE-MARKER", "utf8");
    await fx.writeBot("daily", "---\nprofile: claude-code\n---\nGo.\n");
    const task = await fx.started("daily");
    await fx.settled(task.id, "done");
    const prompt = await fx.seen(task.id, "prompt.txt");
    expect(prompt).toContain(`Your memory folder is \`${fx.memory}`);
    expect(prompt).toContain(join(fx.memory, "inbox"));
    expect(prompt).not.toContain("PROJECT-NOTE-MARKER");
  });

  it("leaves the section out of a later launch when the bot file is deleted", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", "---\nprofile: claude-code\n---\nGo.\n");
    const task = await fx.started("daily");
    await fx.settled(task.id, "done");
    await rm(join(fx.memory, "bots", "daily.md"));
    const prompt = await promptFor(fx.daemon.ledger.tasks.get(task.id) as Task);
    expect(prompt).not.toContain("## Instructions");
    expect(prompt).toContain("## Spec");
    expect(warnings).toContain("bot file missing");
  });

  it("is the same as it was for a task that is no bot run: no Instructions, Spec first", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", "---\nprofile: claude-code\n---\nGo.\n");
    const bot = await fx.started("daily");
    await fx.settled(bot.id, "done");
    const plain = await plainTask(bot);
    const prompt = await promptFor(plain);
    expect(prompt).not.toContain("## Instructions");
    expect(prompt.startsWith(`# Task ${plain.id}: plain\n\n## Spec\n\nplain prompt\n`)).toBe(true);
  });
});

async function plainTask(of: Task): Promise<Task> {
  const now = new Date().toISOString();
  return fx.daemon.ledger.tasks.insert({
    ...of,
    id: newId(),
    title: "plain",
    prompt: "plain prompt",
    status: "stopped",
    origin: "agn",
    bot: null,
    session: undefined,
    createdAt: now,
    updatedAt: now,
  });
}

/** `launchPrompt` reads the ledger, the paths and the log of a context, which the test daemon owns. */
async function promptFor(task: Task): Promise<string> {
  const repo = fx.daemon.ledger.repos.get(task.repoId);
  if (repo === undefined || repo === null) {
    throw new Error("the repo row is gone");
  }
  const log = { warn: (message: string) => warnings.push(message), info: () => undefined };
  const ctx = { paths: fx.daemon.paths, ledger: fx.daemon.ledger, log } as unknown as DaemonContext;
  return await launchPrompt(ctx, repo, task);
}
