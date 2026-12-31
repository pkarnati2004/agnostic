import { mkdirSync } from "node:fs";
import { readdir } from "node:fs/promises";
import type {
  AgnosticPaths,
  AttachInfo,
  ExecutorProvider,
  SessionHandle,
  SessionState,
  TerminalSize,
  TerminalStream,
} from "@agnostic/core";
import { detectHarnesses } from "./detect.js";
import { ExecutorError } from "./error.js";
import { isExitFileFor } from "./exit-file.js";
import { createExitWatch } from "./exit-watch.js";
import { type LaunchDebug, launchSession } from "./launch.js";
import { processProbe, readProcessTable } from "./process-table.js";
import { sendText } from "./send.js";
import { createEventFanout } from "./session-events.js";
import { stopSession } from "./stop.js";
import { openTerminal } from "./terminal.js";
import {
  AGN_SOCKET,
  capturePane,
  createTmuxClient,
  hasSession,
  paneDead,
  runMutation,
  type TmuxClient,
  tmuxClientEnv,
} from "./tmux-client.js";
import { ensureTmuxConfig } from "./tmux-config.js";
import { cleanWorktree, prepareWorktree } from "./worktree.js";

export type TmuxExecutorOptions = {
  paths: AgnosticPaths;
  /** Default `agn`: a socket of agn's own, so `tmux kill-server` never ends a task. */
  socketName?: string;
  /** What tmux client processes run with; the pane's own environment comes from the daemon. */
  env?: Record<string, string>;
  /** Where a launch writes what it noticed; the daemon passes its log. Default: nothing is kept. */
  debug?: LaunchDebug;
};

export async function createTmuxExecutor(opts: TmuxExecutorOptions): Promise<ExecutorProvider> {
  const env = opts.env ?? tmuxClientEnv();
  // The config names a terminal the machine's terminfo has to know, so writing it asks first.
  const configFile = await ensureTmuxConfig(opts.paths);
  const client = createTmuxClient({ socketName: opts.socketName ?? AGN_SOCKET, env, configFile });
  const defaultServer = createTmuxClient({ socketName: null, env, configFile: null });
  mkdirSync(opts.paths.sessions, { recursive: true });

  const events = createEventFanout();
  const watch = createExitWatch(client, opts.paths.sessions, events.emit);
  void watch.scan();
  const probe = processProbe();
  // A pty must never outlive the daemon, so every stream still open at close is closed with it.
  const terminals = new Set<TerminalStream>();

  // The third case - a socket that is neither ours nor the default server - only comes from a task
  // row written before someone changed socketName, so its client is built once and not kept.
  function clientFor(handle: SessionHandle): TmuxClient {
    if (handle.tmuxSocket === client.socket) {
      return client;
    }
    return handle.tmuxSocket === null
      ? defaultServer
      : createTmuxClient({ socketName: handle.tmuxSocket, env, configFile });
  }

  return {
    id: "tmux-local",
    prepare: (input) => prepareWorktree(opts.paths, input),
    launch: (req) => launchSession(client, opts.paths.sessions, req, opts.debug),
    async sessionState(handle): Promise<SessionState> {
      // Null is "no such session"; remain-on-exit holds a dead pane until the watcher reads it.
      const dead = await paneDead(clientFor(handle), handle.tmuxSession);
      if (dead !== null) {
        // A session agn did not launch has no pane-died hook, so no exit file is on its way and a
        // dead pane of its is all agn will ever learn about it.
        return dead ? exitOnItsWay(handle) : "running";
      }
      // No session, but an exit file nobody has swept yet still owes this task its real exit code.
      return (await hasExitFile(opts.paths.sessions, handle.tmuxSession)) ? "exited" : "gone";
    },
    attach(handle): AttachInfo {
      return { kind: "tmux", argv: attachArgv(handle, configFile) };
    },
    send: (handle, text) => sendText(clientFor(handle), handle, text, opts.debug),
    capturePane: (handle) => capturePane(clientFor(handle), handle.tmuxSession),
    async sendKey(handle, key) {
      const target = clientFor(handle);
      if ((await paneDead(target, handle.tmuxSession)) !== false) {
        throw new ExecutorError(`task ${handle.taskId} has no running session`, {
          code: "session-not-running",
          hint: `Run \`agn resume ${handle.taskId}\` to start one.`,
        });
      }
      await runMutation(target, ["send-keys", "-t", handle.tmuxSession, key]);
      if (key !== "Enter" && key !== "Escape") {
        await new Promise((resolve) => setTimeout(resolve, 100));
        await runMutation(target, ["send-keys", "-t", handle.tmuxSession, "Enter"]);
      }
    },
    async terminal(handle, size: TerminalSize): Promise<TerminalStream> {
      if (!(await hasSession(clientFor(handle), handle.tmuxSession))) {
        throw new ExecutorError(`task ${handle.taskId} has no running session`, {
          code: "session-not-running",
          hint: `Run \`agn resume ${handle.taskId}\` to start one.`,
        });
      }
      const stream = openTerminal({ argv: attachArgv(handle, configFile), env, size });
      terminals.add(stream);
      stream.onExit(() => terminals.delete(stream));
      return stream;
    },
    stop: (handle) => stopSession(clientFor(handle), handle, probe),
    clean: (input) => cleanWorktree(opts.paths, input),
    async detect(path, matchers) {
      return detectHarnesses([client, defaultServer], await readProcessTable(), path, matchers);
    },
    onEvent: events.subscribe,
    async close() {
      await watch.close();
      // A copy: closing a stream removes it from the set as soon as its pty reports the exit.
      for (const stream of [...terminals]) {
        stream.close();
      }
      events.clear();
    },
  };
}

/** The user's default server keeps the user's config: `-f` belongs only to a server agn starts. */
function attachArgv(handle: SessionHandle, configFile: string): string[] {
  const socket = handle.tmuxSocket === null ? [] : ["-f", configFile, "-L", handle.tmuxSocket];
  return ["tmux", "-u", ...socket, "attach-session", "-t", handle.tmuxSession];
}

/**
 * A launch of agn's writes an exit file through its pane-died hook, so its dead pane still owes
 * the task an exit code. A session agn adopted has no such hook and no launch id: for that one,
 * dead is the end of the story.
 */
function exitOnItsWay(handle: SessionHandle): SessionState {
  return handle.launchId === null ? "gone" : "exited";
}

async function hasExitFile(sessionsDir: string, session: string): Promise<boolean> {
  const entries = await readdir(sessionsDir).catch(() => [] as string[]);
  return entries.some((entry) => isExitFileFor(entry, session));
}
