#!/usr/bin/env node
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { CoreError, type DaemonProbe, errorMessage } from "@agnostic/core";
import { parseFlags, USAGE } from "./agnd-flags.js";
import { DaemonError } from "./error.js";
import { daemonStatus, restartDaemon, startDaemon, stopDaemon } from "./lifecycle.js";
import { runDaemon } from "./server.js";
import { serviceDeps } from "./service-lifecycle.js";
import { install, serviceLine, uninstall } from "./service-output.js";

// Restart this bin exactly the way it was started, so `start` works from source and from dist.
const ENTRY = [process.execPath, ...process.execArgv, fileURLToPath(import.meta.url)];

const SERVICE = serviceDeps(homedir());

/** `agn daemon <cmd>` (chunk 6) execs this bin, so the CLI never has to import the daemon. */
async function main(argv: string[]): Promise<number | null> {
  const [command, ...rest] = argv;
  const flags = parseFlags(command, rest);
  const port = flags.port;
  switch (command) {
    case "run": {
      // Stays in the foreground: the returned handle is closed by SIGINT or SIGTERM.
      const daemon = await runDaemon(port === undefined ? {} : { port });
      process.stdout.write(`agnd listening on 127.0.0.1:${daemon.port}\n`);
      return null;
    }
    case "start": {
      const started = { entry: ENTRY, deps: SERVICE, ...(port === undefined ? {} : { port }) };
      const info = await startDaemon(started);
      process.stdout.write(`agnd started pid=${info.pid} port=${info.port}\n`);
      return 0;
    }
    case "stop": {
      await stopDaemon({});
      process.stdout.write("agnd stopped\n");
      return 0;
    }
    case "restart": {
      const restarted = {
        force: flags.force,
        entry: ENTRY,
        deps: SERVICE,
        ...(port === undefined ? {} : { port }),
      };
      const info = await restartDaemon(restarted);
      process.stdout.write(`agnd restarted pid=${info.pid} port=${info.port}\n`);
      return 0;
    }
    case "status":
      return status();
    case "install":
      await install({ entry: ENTRY, deps: SERVICE, dryRun: flags.dryRun, port });
      return 0;
    case "uninstall":
      await uninstall(SERVICE);
      return 0;
    default:
      throw new DaemonError(`unknown command "${command ?? ""}"`, {
        code: "request-invalid",
        hint: USAGE,
      });
  }
}

/** Exit 0 running, 2 stale or foreign, 1 stopped, so a script can branch without parsing text. */
async function status(): Promise<number> {
  const probe = await daemonStatus({});
  const code = statusLine(probe);
  process.stdout.write(`${await serviceLine(SERVICE, probe.info?.pid ?? null)}\n`);
  return code;
}

function statusLine(probe: DaemonProbe): number {
  if (probe.state === "running" && probe.info !== null) {
    process.stdout.write(`running pid=${probe.info.pid} port=${probe.info.port}\n`);
    return 0;
  }
  if (probe.state === "foreign") {
    const home = probe.health?.home ?? "an unknown home";
    process.stdout.write(
      `foreign (pid ${probe.health?.pid ?? "?"} on port ${probe.info?.port ?? "?"} serves ${home})\n`,
    );
    return 2;
  }
  if (probe.state === "stale") {
    process.stdout.write(`stale (pid ${probe.info?.pid ?? "?"} not answering)\n`);
    return 2;
  }
  process.stdout.write("stopped\n");
  return 1;
}

const code = await main(process.argv.slice(2)).catch((cause: unknown) => {
  const message = errorMessage(cause);
  const hint = cause instanceof CoreError && cause.hint !== undefined ? `\n${cause.hint}` : "";
  process.stderr.write(`agnd: ${message}${hint}\n`);
  return 1;
});
// `run` answers null because it has not finished: the process lives until a signal closes it.
if (code !== null) {
  process.exit(code);
}
