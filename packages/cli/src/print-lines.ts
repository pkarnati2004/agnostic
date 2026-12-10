import { type CliContext, writeJson } from "./context.js";

/** The daemon's response as JSON under `--json`, the lines otherwise; `lines` runs only then. */
export function printLines(ctx: CliContext, response: unknown, lines: () => string[]): void {
  if (ctx.json) {
    writeJson(ctx.io, response);
    return;
  }
  for (const line of lines()) {
    ctx.io.out(line);
  }
}
