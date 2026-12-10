import { resolve } from "node:path";
import {
  BOT_TEMPLATE_NAMES,
  BOT_TEMPLATES,
  type BotTemplateName,
  DaemonApiError,
  PermissionModeSchema,
  type RunBotRequest,
  type RunBotResponse,
  readTextFile,
  runDir,
} from "@agnostic/core";
import { Command, Option } from "commander";
import { handOverTerminal } from "../attach-session.js";
import { botDetail, botTable } from "../bot-lines.js";
import { type CliContext, writeJson } from "../context.js";
import { CliError } from "../error.js";
import { openInEditor } from "../open-editor.js";
import { repoByRef } from "../resolve-repo.js";
import { worktreeLines } from "./run.js";

/** Injected so a test can watch `agn bot add` open the file without starting an editor. */
export type BotDeps = { openEditor(file: string): Promise<string | null> };

type AddFlags = { from?: string; template?: BotTemplateName };

type RunFlags = {
  repo?: string;
  attach?: boolean;
  permission?: RunBotRequest["permissionMode"];
  ignoreBudget?: boolean;
  skipTests?: boolean;
};

/** The daemon reads and writes `<memory>/bots/`; the CLI reads `--from` and prints. */
export function botCommand(ctx: CliContext, deps?: BotDeps): Command {
  const editor = deps ?? { openEditor: (file: string) => openInEditor(ctx, file) };
  const bot = new Command("bot").description("bots: saved instructions an agent runs on demand");
  bot
    .command("add")
    .argument("<name>", "the bot's name; its file is <memory>/bots/<name>.md")
    .option("--from <file>", "a bot file to copy in, instead of the template")
    .addOption(
      new Option("--template <name>", "start from a starter bot")
        .choices(BOT_TEMPLATE_NAMES)
        .conflicts("from"),
    )
    .description("write a bot file and open it in your editor")
    .action((name: string, flags: AddFlags) => add(ctx, editor, name, flags));
  bot
    .command("list")
    .description("list the bots in the memory folder")
    .action(() => list(ctx));
  bot
    .command("show")
    .argument("<name>", "the bot's name")
    .description("show a bot's settings and instructions")
    .action(async (name: string) => {
      const response = await (await ctx.client()).getBot(name);
      print(ctx, response, () => botDetail(response.bot));
    });
  bot
    .command("run")
    .argument("<name>", "the bot's name")
    .argument("[prompt]", "what this run should do, on top of the bot's instructions")
    .option("--repo <repo>", "run in this repo's worktree; repo id, prefix, name or path")
    .option("--attach", "run interactively in tmux and attach to it")
    .addOption(
      new Option("--permission <mode>", "launch with less than the bot's permission mode").choices(
        PermissionModeSchema.options,
      ),
    )
    .option("--ignore-budget", "start even though the budget is spent, if the bot allows it")
    .option("--skip-tests", "do not run the repo's test_command first, if the bot allows it")
    .description("start one run of a bot, unattended unless --attach")
    .action((name: string, prompt: string | undefined, flags: RunFlags) =>
      run(ctx, name, prompt, flags),
    );
  bot
    .command("remove")
    .argument("<name>", "the bot's name")
    .description("delete a bot's file")
    .action(async (name: string) => {
      const response = await (await ctx.client()).removeBot(name);
      print(ctx, response, () => [`removed ${response.bot.file}`]);
    });
  return bot;
}

async function add(ctx: CliContext, deps: BotDeps, name: string, flags: AddFlags): Promise<void> {
  const text =
    flags.from !== undefined
      ? await readFrom(ctx, flags.from)
      : flags.template !== undefined
        ? BOT_TEMPLATES[flags.template]
        : undefined;
  const response = await (await ctx.client()).addBot({
    name,
    ...(text === undefined ? {} : { text }),
  });
  if (ctx.json) {
    writeJson(ctx.io, response);
    return;
  }
  const { file } = response.bot;
  ctx.io.out(`created ${file}`);
  const editor = await deps.openEditor(file);
  ctx.io.out(
    editor === null ? `edit ${file}, then run agn bot run ${name}` : `opened in ${editor}`,
  );
}

async function readFrom(ctx: CliContext, from: string): Promise<string> {
  const file = resolve(ctx.cwd, from);
  const text = await readTextFile(file);
  if (text === null) {
    throw new CliError(`${file} does not exist`, {
      code: "path-not-found",
      hint: "Pass --from the path of a bot file, or leave it out to start from the template.",
    });
  }
  return text;
}

/** The one form that has something to say with no memory folder: that there are no bots yet. */
async function list(ctx: CliContext): Promise<void> {
  const client = await ctx.client();
  const response = await client.listBots().catch((cause: unknown) => {
    if (!ctx.json && cause instanceof DaemonApiError && cause.code === "memory-not-set") {
      return null;
    }
    throw cause;
  });
  if (response === null) {
    ctx.io.out("no memory folder set; run agn memory init");
    return;
  }
  print(ctx, response, () =>
    response.bots.length === 0
      ? [`no bots in ${response.folder}; run agn bot add <name>`]
      : botTable(response.bots),
  );
}

async function run(
  ctx: CliContext,
  name: string,
  prompt: string | undefined,
  flags: RunFlags,
): Promise<void> {
  const client = await ctx.client();
  const repo =
    flags.repo === undefined
      ? undefined
      : (await repoByRef(ctx, flags.repo, (await client.listRepos({ all: true })).repos)).id;
  const response = await client.runBot(name, {
    ...(prompt === undefined ? {} : { prompt }),
    ...(repo === undefined ? {} : { repo }),
    ...(flags.attach === true ? { attach: true } : {}),
    ...(flags.permission === undefined ? {} : { permissionMode: flags.permission }),
    ...(flags.ignoreBudget === true ? { ignoreBudget: true } : {}),
    ...(flags.skipTests === true ? { skipTests: true } : {}),
  });
  print(ctx, response, () => runLines(ctx, response));
  if (!ctx.json && response.attach !== null) {
    ctx.exitCode = await handOverTerminal(ctx, response.attach.argv);
  }
}

function runLines(ctx: CliContext, { task, attach }: RunBotResponse): string[] {
  return [
    `started ${task.id} ${task.title}`,
    `run:      ${runDir(ctx.paths, task.id)}`,
    ...worktreeLines(task),
    attach === null
      ? `result:   agn status ${task.id}; result.md in the run directory`
      : `attach:   agn attach ${task.id}`,
  ];
}

function print(ctx: CliContext, response: unknown, lines: () => string[]): void {
  if (ctx.json) {
    writeJson(ctx.io, response);
    return;
  }
  for (const line of lines()) {
    ctx.io.out(line);
  }
}
