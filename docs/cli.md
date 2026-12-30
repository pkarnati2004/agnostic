# CLI reference

`agn` is the command-line interface to the daemon. Every command below works without the
workspace open. `agn --help` and `agn <command> --help` print the same information.

| Command | What it does |
|---|---|
| `agn daemon start\|stop\|status\|restart` | Run, inspect or replace the background daemon. `--port <n>` on `start` and `restart`, `--force` on `restart` |
| `agn daemon install\|uninstall` | Start the daemon at login and after a crash through launchd or systemd, or stop doing so. `--port <n>` and `--dry-run` on `install`; see [setup](setup.md#run-it-as-a-service) |
| `agn add <path>` | Register a repo. `--git-init` runs `git init` on a plain folder first; `--new-id` registers a second clone |
| `agn repos` | List the registered repos and mark a repo whose folder is missing. `--all` includes closed ones and names each one's status |
| `agn repo close\|open\|remove <repo>` | Close a repo so it leaves the list and the workspace, keeping its history, or open it again. `remove` hides a repo for good and deletes the worktrees agn made for its tasks, keeping its history; `agn add <path>` brings it back. Close and remove are refused while a task is running or waiting |
| `agn doctor` | Detect installed agents, logins, provider keys, local model servers. `--remote` checks this machine as an always-on host instead: login service, sleep setting, remote access, a signed-in agent that can run unattended, the memory folder and schedules, one `ok`, `warn`, `fail` or `n/a` line each, and exits 1 while any line fails |
| `agn profiles` | List the agent × model combinations you can run right now |
| `agn run "<task>"` | Create a worktree and start an agent. `--profile <id>`, `--harness other:<binary>`, `--model <m>`, `--repo <r>`, `--title <t>`, `--base <ref\|task>`, `--intent <class>`, `--skip-tests`, `--ignore-budget` |
| `agn status [<task>]` | One task, or every task across your repos. `--all` lists everything from inside a worktree |
| `agn queue` | What needs you: tasks waiting for an answer, bot runs blocked on a refused tool with what they needed, and finished runs you have not read |
| `agn queue done <id>` | Mark a finished run read so it leaves the queue |
| `agn result <id>` | Print a bot run's result.md and mark it read; refused with result-missing when the run left none |
| `agn attach [<task>]` | Join the session in your terminal; defaults to the task of the worktree you are in |
| `agn stop <task>` | Stop the session |
| `agn clean [<task>...]` | Remove the worktrees of closed tasks. `--delete-branch` removes the branch too; `--force` removes a worktree that still holds uncommitted work |
| `agn task delete <task>` | Remove the task's worktree and every agn record of it: the row, its events and its outcome. Its branch stays, and so do its usage rows, with no task to count them against. A bot run's folder under `~/.agnostic/runs/` goes too. Refused while the task runs |
| `agn resume [<task>]` | Bring a session back after a reboot, with its history where the agent supports it. Refused while an unattended bot run is working |
| `agn adopt <path>` | Register an agent session you started outside agn. `--task "<title>"`, `--pid <n>`, `--repo <r>` |
| `agn hooks install` | Install the status hook in a repo. `--repo <r>`, `--harness <id>` |
| `agn hooks uninstall` | Remove the status hook and the status line again. `--repo <r>`, `--harness <id>` |
| `agn init` | Create `.ag/`, seeding `instructions.md` from an existing `CLAUDE.md` or `AGENTS.md`. `--from <file>`, `--force`, `--repo <r>` |
| `agn memory init [path]` | Create or adopt the memory folder (default `~/agnostic-memory`) and record it in `config.yaml`. Adds missing entries, changes nothing that exists. See [Memory](memory.md) |
| `agn memory path` | Print the memory folder agn uses; exits 1 when none is set |
| `agn bot add <name>` | Write the bot file `<memory>/bots/<name>.md` from a template and open it in `$VISUAL` or `$EDITOR`. `--template <name>` starts from a starter bot: `coding-lead`, `daily-brief` or `inbox-sorter`. `--from <file>` copies a bot file in instead. Refused when no memory folder is set |
| `agn bot list` | List the bots with their profile, repos, connections, limits and open runs. A file that does not parse is listed with the reason |
| `agn bot show <name>` | Print a bot's settings, whether each connection is set, its open runs and its instructions |
| `agn bot run <name> ["<prompt>"]` | Start one run of a bot as a task. It runs unattended and saves the agent's final message as `result.md` in `~/.agnostic/runs/<task>/`. `--repo <r>` runs it in a worktree of that repo. `--attach` runs it interactively and attaches to it. `--permission <mode>` lowers its permission mode. `--ignore-budget` starts it when the budget is spent. `--skip-tests` does not run the repo's tests first. The bot's file must allow each of these two flags |
| `agn bot remove <name>` | Delete the bot's file |
| `agn schedule add <bot>` | Start the bot's runs on a trigger. Pass one of `--daily HH:MM` (the daemon's local time; `--weekdays mon,tue` limits the days, `--catch-up` runs once when agnd starts after a missed time), `--every <N>m` or `--every <N>h` (1m to 24h), or `--watch <folder>` (runs after the folder changes and then stays unchanged for `--quiet`, default `30s`; `--gap`, default `5m`, is the least time between two runs). `--repo <r>` runs it in a worktree of that repo. `--prompt "<text>"` is added to the bot's instructions |
| `agn schedule list` | List the schedules with their trigger, next run, last run and state: `on`, `paused`, or the problem that stops the next run |
| `agn schedule pause <id>` | Stop a schedule firing until it is resumed. `<id>` is the schedule's id or a prefix |
| `agn schedule resume <id>` | Let a paused schedule fire again, and print its next run. `<id>` is the schedule's id or a prefix |
| `agn schedule remove <id>` | Delete a schedule. `<id>` is the schedule's id or a prefix |
| `agn schedule run-now <id>` | Start one run of the schedule's bot now, whether or not the schedule is paused. `<id>` is the schedule's id or a prefix |
| `agn sync` | Regenerate `CLAUDE.md` and `AGENTS.md` from `.ag/instructions.md`, the MCP servers of `.ag/mcp.yaml` into each agent's own config, and the agents and commands of `.ag/workflows/` into the directories each agent's registry row names (today only Claude Code has them). A role on an agent with none gets no agent file, and its line says so. `--dry-run`, `--force`, `--repo <r>` |
| `agn workflow init\|list\|show` | Declare roles for a repo's pipeline in `.ag/workflows/`. `--template none\|single\|tiered`, `--name <n>`, `--force`, `--repo <r>` |
| `agn recommend "<task>"` | Recommend a profile, with reasons and sources. `--repo <r>`, `--intent <class>`, `--subscriptions-only` |
| `agn handoff [<task>] --to <id\|harness>` | Stop a task and hand its work to another agent with a structured note. `--note <text>` (`-` reads stdin), `--note-file <path>` |
| `agn usage [<task>]` | Today's and this week's usage per plan, or one task's |
| `agn outcomes <task>` | What the task changed, what passed, what you kept |
| `agn changes [<task>]` | Files the task changed against its base, with counts and whether each is unstaged, staged or committed. `--patch <path>` prints one file's diff |
| `agn pr [<task>]` | Push the branch and open its pull request. `--title <t>`, `--no-open` |
| `agn update [<task>]` | Ask the agent to bring the branch up to date with its base: rebase if never pushed, merge if pushed |
| `agn commit [<task>]` | Ask the agent to commit its uncommitted work, with the prompt in `.ag/prompts/commit.md` or agn's default |
| `agn compare "<prompt>"` | Run one prompt on 2-4 profiles at once, one worktree each. `--profiles a,b`; omitted, agn's pick and its alternative |
| `agn compare show <id>` | One table over the agents: files, lines, tests, cost, time |
| `agn compare pick <id> <task>` | Keep one; the others are stopped and their worktrees removed, branches kept |
| `agn open [<task>]` | Open the task's directory in your editor. `--editor <id>` |
| `agn catalog show <profile>` / `agn catalog update` | Print the benchmark rows behind a recommendation, or fetch the latest catalog |
| `agn connect add <name>` | Add an MCP server for the machine's agents: `--url <url>` with `--header KEY=VALUE`, or `--command <cmd>` with `--arg <a>` and `--env KEY=VALUE` (each repeatable). `--repo <r>` (repeatable) or `--all-repos` picks whose tasks get it. Write a credential as `$NAME` in `--env` or `--header`, never as the value and never in the URL |
| `agn connect list` / `agn connect remove <name>` | List the MCP servers added with `agn connect add`, with their repos and the secrets they reference, or remove one |
| `agn secret set <NAME>` | Store a single-line secret from stdin (piped, or typed with echo off on a terminal) in the macOS Keychain or `~/.agnostic/secrets/`; see [Connections and secrets](connections.md) |
| `agn secret list` / `agn secret remove <NAME>` | List known secret names, whether each is set in the store or environment, and where it is used, or remove a stored secret |
| `agn mcp` | Serve agn's commands to an agent over MCP on stdin and stdout; see [docs/mcp.md](docs/mcp.md) |
| `agn mcp clients add\|list\|revoke` | Issue, list or revoke scoped bearer tokens (`agnc_*`) for remote MCP clients calling `POST /mcp`. Flags on `add`: `--read-only`, `--repos <a,b>`, `--max-running <n>`, `--allow-ignore-budget`, `--allow-skip-tests`, `--allow-bot-run` |
| `agn remote enable\|status\|disable` | Forward `/mcp` alone over your tailnet through Tailscale Serve (`https://<machine>/mcp`), check status, or remove the `/mcp` forward; see [Remote access](remote.md) |
| `agn ui` | Open the workspace in your browser. `--no-open` prints the address instead |

Every command prints plain text: one aligned table for a list, `key: value` lines for a single
thing, no colours. `--json` prints the daemon's response body instead, so scripts read the same
types the UI does. Errors go to stderr as `agn: <message>` with an indented hint. Exit codes are 0
for ok, 1 for a command that failed and 2 for a command line that was wrong; `agn daemon status`
answers with its code instead (0 running, 1 stopped, 2 stale).

Any command starts the daemon if it is not already running, except `agn daemon status` and
`agn daemon stop`. `AGNOSTIC_HOME` moves everything agn stores away from `~/.agnostic`.
