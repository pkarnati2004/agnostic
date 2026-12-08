import { DaemonError } from "./error.js";

export const USAGE =
  "usage: agnd run|start|stop|status|restart|install|uninstall [--port <n>] [--force] [--dry-run]";

export type Flags = { port?: number; force: boolean; dryRun: boolean };

/** Port 0 asks the OS for any free port; a unit restarted at login would land somewhere new each time. */
export function parseFlags(command: string | undefined, args: string[]): Flags {
  const flags: Flags = { force: false, dryRun: false };
  const lowest = command === "install" ? 1 : 0;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--force" || arg === "--dry-run") {
      flags[arg === "--force" ? "force" : "dryRun"] = true;
      continue;
    }
    if (arg === "--port") {
      i += 1;
      const value = Number(args[i]);
      if (!Number.isInteger(value) || value < lowest || value > 65535) {
        throw new DaemonError(
          `--port needs a number from ${lowest} to 65535, not "${args[i] ?? ""}"`,
          { code: "request-invalid", hint: USAGE },
        );
      }
      flags.port = value;
      continue;
    }
    throw new DaemonError(`unknown flag "${arg ?? ""}"`, { code: "request-invalid", hint: USAGE });
  }
  return flags;
}
