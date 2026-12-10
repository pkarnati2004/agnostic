import type { CliContext } from "./context.js";

/**
 * Opens a file in `$VISUAL` or `$EDITOR` when a person is at the terminal; answers the editor it
 * used, or null when it opened none. `code --wait` is split on spaces, as a shell would split it.
 */
export async function openInEditor(ctx: CliContext, file: string): Promise<string | null> {
  const editor = (ctx.env.VISUAL || ctx.env.EDITOR || "").trim();
  const [command, ...args] = editor.split(/\s+/);
  if (ctx.stdin.isTTY !== true || command === undefined || command === "") {
    return null;
  }
  try {
    const result = await ctx.spawn(command, [...args, file], { stdio: "inherit" });
    if ((result.exitCode ?? 0) !== 0) {
      throw new Error(`exited with code ${result.exitCode}`);
    }
    return editor;
  } catch (cause) {
    // The file is already written, so the caller's fallback line is the next step either way.
    ctx.io.err(`could not start ${editor}: ${cause instanceof Error ? cause.message : cause}`);
    return null;
  }
}
