import { resolve } from "node:path";
import type { MemoryInitResponse } from "@agnostic/core";
import { Command } from "commander";
import { type CliContext, writeJson } from "../context.js";

/** The daemon writes the folder and config.yaml; the CLI only resolves the path and prints. */
export function memoryCommand(ctx: CliContext): Command {
  const memory = new Command("memory").description(
    "the folder of Markdown notes every repo task is told about",
  );
  memory
    .command("init")
    .argument("[path]", "a new or existing folder; ~/agnostic-memory when left out")
    .description("create or adopt the memory folder and make it the one agn uses")
    .action(async (path: string | undefined) => {
      const client = await ctx.client();
      const response = await client.memoryInit(
        path === undefined ? {} : { path: resolve(ctx.cwd, path) },
      );
      if (ctx.json) {
        writeJson(ctx.io, response);
        return;
      }
      for (const write of response.writes) {
        ctx.io.out(`${write.action} ${write.file}`);
      }
      ctx.io.out(pathLine(response));
    });
  memory
    .command("path")
    .description("print the memory folder agn uses")
    .action(async () => {
      const { config } = await (await ctx.client()).config();
      const path = config.memory.path;
      if (ctx.json) {
        writeJson(ctx.io, { path });
      } else if (path !== null) {
        ctx.io.out(path);
      } else {
        ctx.io.err("agn: no memory folder set");
        ctx.io.err("  hint: run agn memory init [path]");
      }
      // The exit code answers "is one set" for a script, in both output forms.
      ctx.exitCode = path === null ? 1 : 0;
    });
  return memory;
}

function pathLine(response: MemoryInitResponse): string {
  const changed = response.previous !== null && response.previous !== response.path;
  return `memory path: ${response.path}${changed ? ` (was ${response.previous})` : ""}`;
}
