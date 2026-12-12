import { isClosed, type RunResultResponse } from "@agnostic/core";
import { Command } from "commander";
import { type CliContext, writeJson } from "../context.js";
import { CliError } from "../error.js";

/** Prints result.md as written, then marks the run read: printing a result is reading it. */
export function resultCommand(ctx: CliContext): Command {
  return new Command("result")
    .description("print a bot run's result.md and mark the run read")
    .argument("<id>", "a bot run's task id or prefix")
    .action(async (id: string) => {
      const client = await ctx.client();
      const response = await client.runResult(id);
      const { task, result } = response;
      if (ctx.json) {
        writeJson(ctx.io, response);
      } else if (result === null) {
        throw missing(response);
      } else {
        // As written, plus a final newline when the file has none: io.out ends every line itself.
        ctx.io.out(result.replace(/\n$/, ""));
      }
      // A run still open (a blocked run waiting on resume) leaves the queue when it ends, not here.
      if (result !== null && isClosed(task.status)) {
        await client.markRead(task.id);
      }
    });
}

function missing({ task, record }: RunResultResponse): CliError {
  if (record === null) {
    return new CliError(`no result.md for ${task.id}: an attached run writes no result.md`, {
      code: "result-missing",
      hint: `Run agn status ${task.id} to see the task.`,
    });
  }
  const ending = record.failure === null ? record.status : `${record.status} (${record.failure})`;
  const state = isClosed(record.status) ? `the run ended ${ending}` : `the run is ${ending}`;
  return new CliError(`no result.md for ${task.id}: ${state}`, {
    code: "result-missing",
    hint: isClosed(task.status)
      ? `Run agn queue done ${task.id} to take it off the queue.`
      : `Run agn status ${task.id} to see where the run is.`,
  });
}
