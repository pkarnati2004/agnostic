import { mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { type AgnosticPaths, ProcessError, type RunResult, spawn } from "@agnostic/core";

export type FakeAgnd = { pid: number; port: number; close(): Promise<void> };

/**
 * What a service manager would start: a live child for the pid, a server answering `/health` for
 * this home, and the daemon.json that names both. SIGTERM to the pid ends it, as `agnd stop` would.
 */
export async function fakeAgnd(paths: AgnosticPaths): Promise<FakeAgnd> {
  const child = spawn(process.execPath, ["-e", "setTimeout(() => undefined, 60_000)"]);
  child.catch(() => undefined);
  const pid = child.pid ?? 0;
  const startedAt = new Date().toISOString();
  const server = createServer((_request, response) => {
    const body = { pid, port, startedAt, version: "0.0.0-fake", home: paths.home };
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify(body));
  });
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  const port = (server.address() as AddressInfo).port;
  await mkdir(paths.home, { recursive: true });
  await writeFile(paths.daemon, JSON.stringify({ pid, port, startedAt }));
  return {
    pid,
    port,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((closed) => server.close(() => closed()));
      child.kill("SIGKILL");
    },
  };
}

/**
 * A launchctl that records every argv and starts a fake agnd where the real one would start agnd.
 * `loaded` is what `print` answers until a bootstrap, kickstart or bootout changes it.
 */
export function fakeLaunchctl(paths: AgnosticPaths, opts: { loaded: boolean }) {
  const calls: string[][] = [];
  const started: FakeAgnd[] = [];
  let loaded = opts.loaded;
  const run = async (command: string, args: string[] = []): Promise<RunResult> => {
    calls.push([command, ...args]);
    const [sub] = args;
    if (sub === "print" && !loaded) {
      throw new ProcessError("launchctl print exited with code 113", {
        code: "process-failed",
        command,
        args,
        exitCode: 113,
        stderr: "",
      });
    }
    if (sub === "bootout" || args.includes("-k")) {
      await started.at(-1)?.close();
      loaded = sub !== "bootout";
    }
    if (sub === "bootstrap" || sub === "kickstart") {
      loaded = true;
      started.push(await fakeAgnd(paths));
    }
    const pid = started.at(-1)?.pid;
    const stdout = sub === "print" && pid !== undefined ? `\tpid = ${pid}\n` : "";
    return { stdout, stderr: "", exitCode: 0, durationMs: 1 };
  };
  return { run, calls, started };
}
