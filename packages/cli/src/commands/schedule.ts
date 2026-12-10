import { resolve } from "node:path";
import {
  type DaemonClient,
  parseTriggerFlags,
  type ScheduleResponse,
  type TriggerFlags,
} from "@agnostic/core";
import { Command } from "commander";
import type { CliContext } from "../context.js";
import { printLines } from "../print-lines.js";
import { repoByRef } from "../resolve-repo.js";
import { addedLines, nextLine, scheduleTable } from "../schedule-lines.js";
import { runLines } from "./bot.js";

type AddFlags = TriggerFlags & { catchUp?: boolean; repo?: string; prompt?: string };

/** The daemon owns the schedules and fires them; the CLI builds the trigger and prints. */
export function scheduleCommand(ctx: CliContext): Command {
  const schedule = new Command("schedule").description(
    "schedules: start a bot's runs at a time or when a folder changes",
  );
  schedule
    .command("add")
    .argument("<bot>", "the bot's name")
    .option("--daily <HH:MM>", "run every day at this time, in the daemon's local time")
    .option("--weekdays <days>", "with --daily: only on these days, as in mon,tue")
    .option("--catch-up", "with --daily: run once when agnd starts after a missed time")
    .option("--every <interval>", "run every <N>m or <N>h, from 1m to 24h")
    .option("--watch <folder>", "run when the folder changes and then stays unchanged")
    .option("--quiet <wait>", "with --watch: how long the folder stays unchanged first (30s)")
    .option("--gap <wait>", "with --watch: the least time between two runs (5m)")
    .option("--repo <repo>", "run in this repo's worktree; repo id, prefix, name or path")
    .option("--prompt <text>", "what each run should do, on top of the bot's instructions")
    .description("start a bot's runs at a time or when a folder changes")
    .action((bot: string, flags: AddFlags) => add(ctx, bot, flags));
  schedule
    .command("list")
    .description("list the schedules, when each fires next and why one cannot")
    .action(async () => {
      const response = await (await ctx.client()).listSchedules();
      printLines(ctx, response, () =>
        response.schedules.length === 0
          ? ["no schedules; run agn schedule add <bot> --daily 08:30"]
          : scheduleTable(response.schedules),
      );
    });
  byId(schedule, "pause", "stop a schedule firing until it is resumed").action(
    change(
      ctx,
      (client, id) => client.pauseSchedule(id),
      ({ schedule }) => [`paused ${schedule.id}`],
    ),
  );
  byId(schedule, "resume", "let a paused schedule fire again").action(
    change(
      ctx,
      (client, id) => client.resumeSchedule(id),
      ({ schedule }) => [`resumed ${schedule.id}`, nextLine(schedule)],
    ),
  );
  byId(schedule, "remove", "delete a schedule").action(
    change(
      ctx,
      (client, id) => client.removeSchedule(id),
      ({ schedule }) => [`removed ${schedule.id}`],
    ),
  );
  byId(schedule, "run-now", "start one run of the schedule's bot now, paused or not").action(
    async (id: string) => {
      const response = await (await ctx.client()).runSchedule(id);
      printLines(ctx, response, () => runLines(ctx, response));
    },
  );
  return schedule;
}

async function add(ctx: CliContext, bot: string, flags: AddFlags): Promise<void> {
  // Refused here, before any request, so a typo in a flag never reaches the daemon.
  const parsed = parseTriggerFlags(flags);
  const trigger =
    parsed.kind === "watch" ? { ...parsed, path: resolve(ctx.cwd, parsed.path) } : parsed;
  const client = await ctx.client();
  const repo =
    flags.repo === undefined
      ? undefined
      : (await repoByRef(ctx, flags.repo, (await client.listRepos({ all: true })).repos)).id;
  const response = await client.addSchedule({
    bot,
    trigger,
    ...(flags.catchUp === true ? { catchUp: true } : {}),
    ...(repo === undefined ? {} : { repo }),
    ...(flags.prompt === undefined ? {} : { prompt: flags.prompt }),
  });
  printLines(ctx, response, () => addedLines(response.schedule));
}

function byId(parent: Command, name: string, description: string): Command {
  return parent
    .command(name)
    .argument("<id>", "the schedule's id or a prefix of it")
    .description(description);
}

/** Pause, resume and remove: one call by id, then the row's lines. */
function change(
  ctx: CliContext,
  call: (client: DaemonClient, id: string) => Promise<ScheduleResponse>,
  lines: (response: ScheduleResponse) => string[],
): (id: string) => Promise<void> {
  return async (id) => {
    const response = await call(await ctx.client(), id);
    printLines(ctx, response, () => lines(response));
  };
}
