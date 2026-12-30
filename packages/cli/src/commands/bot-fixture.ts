// The stubbed daemon and the rows the two `agn bot` test files share.
import {
  type AddBotRequest,
  agnosticPaths,
  type BotRow,
  DaemonApiError,
  type DaemonClient,
  LimitsSchema,
  type ProcessOptions,
  type RepoListRow,
  type RunBotRequest,
  type spawn,
  type Task,
} from "@agnostic/core";
import { createTestContext } from "../test-context.js";
import { botCommand } from "./bot.js";

const PATHS = agnosticPaths("/home/.agnostic");
export const FOLDER = "/m/bots";
export const ARGV = ["tmux", "-u", "-L", "agn", "attach-session", "-t", "agn-w2n7k4vxyz"];

export function row(name: string, over: Partial<BotRow> = {}): BotRow {
  return {
    name,
    file: `${FOLDER}/${name}.md`,
    profile: "claude-code",
    connections: [],
    limits: LimitsSchema.parse({}),
    instructions: "Say hello.",
    problem: null,
    unknownConnections: [],
    openRuns: 0,
    ...over,
  };
}

export const run: Task = {
  id: "w2n7k4vxyz",
  repoId: "h8m3k2pqrs",
  title: "daily: hello",
  prompt: "hello",
  profileId: "claude-code:default:native",
  worktreePath: null,
  branch: null,
  status: "running",
  origin: "bot",
  baseCommit: null,
  compareId: null,
  bot: "daily",
  startedBy: null,
  createdAt: "2026-12-10T10:00:00.000Z",
  updatedAt: "2026-12-10T10:00:00.000Z",
};

const api: RepoListRow = {
  id: "r7k2m4pqrs",
  path: "/work/api",
  kind: "git",
  name: "api",
  addedAt: "2026-09-11T10:00:00.000Z",
  status: "active",
  testCommand: null,
  pathPresent: true,
};

type Seen = {
  added: AddBotRequest[];
  runs: RunBotRequest[];
  opened: string[];
  spawned: string[][];
};

export function cli(
  client: Partial<DaemonClient> = {},
  opts: { editor?: string | null; cwd?: string } = {},
) {
  const seen: Seen = { added: [], runs: [], opened: [], spawned: [] };
  const fakeSpawn = ((command: string, args: string[] = [], _opts: ProcessOptions = {}) => {
    seen.spawned.push([command, ...args]);
    return Promise.resolve({ exitCode: 0 }) as unknown as ReturnType<typeof spawn>;
  }) as typeof spawn;
  const test = createTestContext({
    paths: PATHS,
    cwd: opts.cwd ?? "/work",
    spawn: fakeSpawn,
    client: {
      addBot: (body) => {
        seen.added.push(body);
        return Promise.resolve({ bot: row(body.name) });
      },
      runBot: (_name, body) => {
        seen.runs.push(body);
        return Promise.resolve({ task: run, attach: null });
      },
      listRepos: () => Promise.resolve({ repos: [api], cursor: 0 }),
      ...client,
    },
  });
  const deps = {
    openEditor: (file: string) => {
      seen.opened.push(file);
      return Promise.resolve(opts.editor ?? null);
    },
  };
  const parse = (args: string[]) => botCommand(test.ctx, deps).parseAsync(args, { from: "user" });
  return { ...test, seen, parse };
}

export function refusal(
  message: string,
  code: string,
  status: number,
  hint: string,
): DaemonApiError {
  return new DaemonApiError(message, { code, status, hint });
}
