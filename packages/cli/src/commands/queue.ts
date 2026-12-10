import { Command } from "commander";
import { type CliContext, writeJson } from "../context.js";
import { queueTable } from "../queue-lines.js";

/** `agn queue` lists what needs the user; `agn queue done` takes a finished run off the list. */
export function queueCommand(ctx: CliContext): Command {
  const queue = new Command("queue")
    .description("what needs you: questions, blocked bot runs and unread results")
    .action(async () => {
      const response = await (await ctx.client()).queue();
      if (ctx.json) {
        writeJson(ctx.io, response);
        return;
      }
      for (const line of queueTable(response.rows)) {
        ctx.io.out(line);
      }
    });
  queue
    .command("done")
    .argument("<id>", "a finished bot run's task id or prefix")
    .description("mark a finished run read so it leaves the queue")
    .action(async (id: string) => {
      const response = await (await ctx.client()).markRead(id);
      if (ctx.json) {
        writeJson(ctx.io, response);
        return;
      }
      ctx.io.out(`done ${response.task.id}`);
    });
  return queue;
}
