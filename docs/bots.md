# Bots: saved instructions an agent runs on demand

Run `agn memory init` once to set up a memory folder. Run `agn bot add <name>` to write the bot file `<memory>/bots/<name>.md` from a template. Edit the file: settings at the top, instructions below. Then run `agn bot run <name> "prompt"`. The run is an ordinary task: it shows in `agn status`, and the agent's final message is saved as `result.md`.

`agn bot add` opens the file in `$VISUAL` or `$EDITOR` when the terminal is interactive. Otherwise it prints the file's path. `agn bot add <name> --from <file>` copies a bot file you already wrote. `agn bot add` is refused when no memory folder is set.

## Starter bots

`agn bot add <name> --template <template>` writes a starter bot instead of the blank file. There are three:

- `coding-lead` makes a change in a repo. Run it with `--repo <repo>` and a request. It reports the branch, the test result and a pull request title and body. It opens no pull request.
- `daily-brief` lists what is new in the memory inbox and the open tasks of the repo it runs in. Run it with `--repo <repo>` to list that repo's tasks.
- `inbox-sorter` writes one line per inbox file and where it belongs. It moves nothing.

Each starts at the restrictive settings: `permissionMode: default`, one run at a time, no push and no pull request. The brief and the sorter change nothing, so they run to `done` as written when an agent billed to a subscription is installed: `profile: recommended` picks the cheapest one. With none, `agn bot run` is refused and names the profiles you can set in the file; each of those bills per token. The coding lead changes files: in `default` mode its first change is refused and the run ends `waiting`; `agn resume <task>` opens it so you can approve, or set `permissionMode: edits` in its file.

Edit the file: it is yours once written. `agn bot add --template` with a name that is not one of the three lists them.

## The bot file

A bot file is front matter between two `---` lines, then the instructions. The file must start with `---`. Every key is optional:

```markdown
---
profile: claude-code
connections: [linear]
repos: all
permissionMode: edits
---
Read the open issues labelled triage and write a summary of each.
```

| Key | Default | Meaning |
|---|---|---|
| `profile` | `recommended` | A profile id, a harness id, or `recommended` |
| `connections` | `[]` | Names of MCP servers from `agn connect list` |
| `repos` | `all` | `all`, or a list of repo ids the bot may run in |
| `maxRunning` | `2` | How many runs of this bot may be open at once; `0` refuses every run |
| `permissionMode` | `default` | `default`, `edits` or `full`: the most agn launches the bot with |
| `allowIgnoreBudget` | `false` | Whether `--ignore-budget` is allowed |
| `allowSkipTests` | `false` | Whether `--skip-tests` is allowed |
| `allowPush` | `false` | Whether the agent may push |
| `allowPr` | `false` | Whether the agent may open a pull request |

The body is the instructions. agn sends it with every run, in a `## Instructions` section of the prompt. The body must not be empty. An unknown key or a wrong value makes the file invalid, and the error names the key.

The bot's name is the file name without `.md`. A name is letters, digits, `-` and `_`, up to 64 characters, and starts with a letter or digit. agn reads the file at each run, so an edit counts from the next run. `agn bot list` lists a file that does not parse with the reason. `agn bot remove <name>` deletes the file. Save on a bot's tab in the workspace rewrites the file from its fields and does not keep comments in the front matter; see [Bots](workspace.md#bots).

`profile: recommended` in a repo picks what `agn run` picks with no `--profile`. With no repo, it picks the cheapest subscription-billed profile that can run unattended.

## Where a run works

With `--repo <repo>`, the run works in a new worktree of that repo, as `agn run` does. Without `--repo`, it works in its own folder, `~/.agnostic/runs/<task>/`. These runs belong to a repo named `home` that agn creates, and `agn status` lists them under it.

Every unattended run has the folder `~/.agnostic/runs/<task>/`, with or without `--repo`. When the run ends, the folder holds `run.json`, and `result.md` when the agent returned a final message:

- `result.md`: the agent's final message, as written. Absent after a stop, a timeout or a run that printed no result.
- `run.json`: the run's status, the tools it was refused (`needed`), the exit code, the session id, the start and end times, and `failure`: why a failed run failed, one of `exit`, `timeout`, `no-result` or `error`.

A Claude Code run also gets `.claude/settings.json` in the folder it works in (the run folder, or the worktree with `--repo`), which agn writes for its hooks.

`agn status <task>` prints the path of `result.md` once it exists. `agn clean` does not remove the run folder. `agn task delete <id>` removes the run's directory under `runs/`, with its `result.md` and `run.json`, along with the worktree of a repo run; the branch stays.

## Unattended and attached runs

`agn bot run` starts the agent with nobody attached, through the agent's own one-shot mode (`claude -p`, `codex exec`). There is no tmux session. The run ends `done`, `failed`, `waiting` or `stopped`. An unattended run that is still working after 30 minutes is stopped and ends `failed`. To start unattended runs at a time or when a folder changes, see [schedules.md](schedules.md).

`agn bot run <name> --attach` starts the agent interactively in tmux and attaches to it, as `agn run` does. An attached run writes no `result.md` or `run.json`. `--permission` is refused with `--attach`.

Not every agent has a one-shot mode agn can run. `agn doctor` prints the installed agents that can run unattended:

```
unattended runs: claude-code, codex (not available for pi)
```

A Codex run never ends `waiting`: agn cannot read a refused tool from its output yet, so a blocked Codex run ends `done` or `failed`.

## Blocked runs

When the agent is refused a tool because of its permission mode, the run ends `waiting`. `run.json` lists the refused tools in `needed`, and `result.md` holds whatever message came back. `agn status` and the workspace list the run with the other tasks that need you.

`agn resume <task>` opens the run as an interactive session in tmux, with its history, so you can answer the agent. When the agent's saved session is gone, `agn resume` starts a new session with the bot's instructions again.

`agn resume` and `agn commit` on a run that is still working are refused. Stop it first, or wait for it to end `waiting`.

## What needs you

`agn queue` lists what needs you, oldest first. The workspace shows the same list under "Needs you" in the sidebar. A row is one of three kinds:

- `question`: a task waiting for an answer in its own session.
- `blocked`: an unattended run that ended `waiting`, with the tools it was refused.
- `result`: an unattended run that ended `done` or `failed` and that you have not read.

A question leaves the list when you answer it. A blocked run leaves when you resume or stop it. A result stays in the list until you open the run in the workspace, print it with `agn result`, or mark it done. A run you stopped is not listed, and neither is a task in a closed repo.

`agn result <id>` prints the run's `result.md` and marks the run read. A run with no `result.md` is refused with `result-missing` and stays in the list. `agn queue done <id>` marks a finished run read without printing it.

In the workspace, an unattended run's tab shows its state, `result.md` and `run.json` in place of a terminal; see [Runs](workspace.md#runs).

A run you resumed leaves the list like any task in a session: it is a question while it waits, and nothing is listed when it ends; `agn result` still prints the last unattended ending.

The Mac app can post a notification when a row joins the list: turn on "Notify in the Mac app" under Settings → Tasks and worktrees (`notifications.queue` in `config.yaml`). Off by default.

## Stopping a run

`agn stop` on an unattended run ends the agent and every process it started. If the agent has not exited ten seconds after the stop, agn records the run as `stopped` anyway; a process that detached itself from the run can outlive it until the next agnd start.

If agnd is killed outright rather than stopped, a run in progress keeps working with nobody to read its result. The next time agnd starts it ends that run and marks it `stopped`; its result is not saved. `agn daemon stop` ends running runs before agnd exits.

## Limits

| Limit | What agn does |
|---|---|
| `repos` | Refuses `--repo` for a repo not in the list |
| `maxRunning` | Refuses a run while the bot has that many queued, running or waiting runs |
| `permissionMode` | Launches the agent with that mode's flags and no more |
| `allowIgnoreBudget` | Refuses `--ignore-budget` unless `true` |
| `allowSkipTests` | Refuses `--skip-tests` unless `true` |
| `allowPush` | Adds a line to the prompt unless `true` (see below) |
| `allowPr` | Adds a line to the prompt unless `true` (see below) |

agn adds one prompt line for the two push limits. With both `false`, the line is `Do not push or open a pull request.` With only `allowPush` false, it is `Do not push.` With only `allowPr` false, it is `Do not open a pull request.` With both `true`, agn adds no line.

The daemon enforces repos, maxRunning, permissionMode and the two flags; allowPush and allowPr are an instruction in the prompt, not a sandbox.

agn launches each agent with these flags for the three permission modes. For Codex, the flags are what agn passes to `codex exec`:

| Mode | Claude Code | Codex |
|---|---|---|
| `default` | no flag: a tool that would ask is refused | `-s read-only` |
| `edits` | `--permission-mode acceptEdits` | `-s workspace-write` |
| `full` | `--dangerously-skip-permissions` | `--dangerously-bypass-approvals-and-sandbox` |

agn has not yet run either one-shot form against a real agent. The flags are the ones each CLI documents. The result format agn reads from `claude -p --output-format json` and `codex exec --json` is unverified until a real run; report a real run that ends `failed` with no `result.md`.

`agn bot run --permission <mode>` may lower the bot's mode for one run, never raise it. To raise it, change `permissionMode` in the file.

## Connections

`connections` names MCP servers you added with `agn connect add`. agn checks each name against `~/.agnostic/mcp.yaml` when a run starts and refuses the run when a name is not there. `agn bot show` marks each name `set` or `unknown`.

agn does not pass the connections to the run yet. `agn bot show` says `delivery: not delivered until secrets land` for a bot that names any.

## Budgets and usage

A bot run is a task, so budgets and usage apply as for any task. A run on a profile billed by the token, such as an API key, is refused when the budget is spent. `--ignore-budget` starts it anyway, if the bot allows it. The run's tokens count in `agn usage` under its profile. See [usage.md](usage.md).
