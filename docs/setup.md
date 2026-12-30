# Setup

agnostic doesn't ship any agent. Install and log in to the ones you want, then run `agn doctor` to confirm it sees them. Links go to each project's own install docs, which change faster than this page.

## Prerequisites

- **Node 22+** - https://nodejs.org
- **git 2.40+**
- **tmux 3.3 or newer** - `brew install tmux` (macOS) / `apt install tmux` (Linux). Sessions run inside tmux on a private server (`tmux -L agn ls` lists them) so you can attach from any terminal.
- **gh** (optional, for PR creation) - https://cli.github.com

## agn itself

```bash
npm i -g agnostic-dev
agn doctor
```

The package carries the `agn` command, the daemon and the workspace page. npm installs two native packages beside it, `better-sqlite3` and `node-pty`, with prebuilt binaries for Node 22; nothing agn runs afterwards reaches the network for them.

### From a checkout

```bash
git clone https://github.com/pkarnati2004/agnostic && cd agnostic
pnpm install && pnpm build
pnpm agn doctor                  # runs the CLI from source; flags as on the real command
```

`pnpm pack:npm` builds the same tarball npm publishes, `build/npm/agnostic-dev-<version>.tgz`, and `npm i -g <that file>` installs it. [CONTRIBUTING.md](../CONTRIBUTING.md) has the rest.

### Mac app

The Mac app is the same workspace in its own window, with the daemon inside it: Node is not needed, tmux still is (`brew install tmux`; the app says so on first open if it is missing). It starts the daemon if none is running and reuses the one `agn` started, so the terminal and the app see the same tasks. Quit leaves the daemon running, like closing a terminal does; "Quit and Stop Daemon" in the app menu ends it. When the daemon is installed as a login service, the app starts it through launchd instead of starting its own, and "Quit and Stop Daemon" leaves it stopped until the next login or `agn daemon start`. The Mac app for Apple silicon is on the Releases page, https://github.com/pkarnati2004/agnostic/releases/latest, signed with a Developer ID and notarized. Open the dmg and drag agnostic to Applications.

## Agents

| Agent | Install and login | Billing agnostic uses |
|---|---|---|
| **Claude Code** | https://code.claude.com/docs - `npm i -g @anthropic-ai/claude-code`, then `claude` and sign in with your Claude Pro/Max/Team account | Your Claude plan |
| **Codex CLI** | https://github.com/openai/codex - `npm i -g @openai/codex`, then `codex` and sign in with ChatGPT | Your ChatGPT plan |
| **Pi** | https://pi.dev/docs/latest/quickstart - `npm i -g @earendil-works/pi-coding-agent`, then `/login` | API keys or subscription per Pi's docs |
| **OpenCode** | https://opencode.ai/docs - `npm i -g opencode-ai`, then configure providers | API keys |
| **OMP** | The project's docs | API keys per OMP's docs; agn counts tokens from its session files |
| **Gemini CLI, Cursor Agent, Copilot CLI, Kimi CLI, Factory Droid, Devin CLI, Grok CLI, Mimo Code, OpenClaude, Command Code** | Each project's docs | Status only: agn installs a hook and shows the session, and counts no tokens |
| **Aider, Goose, Amp, Qwen Code, Kiro, Crush, …** | Each project's docs | Launch and attach only in agnostic |

agn installs each agent's hook in the directory that agent reads by default, under your home.
Moving an agent's config with `GROK_HOME`, `COPILOT_HOME`, `KIMI_CODE_HOME`, `XDG_CONFIG_HOME` or
`OPENCODE_CONFIG_DIR` is not supported.

Claude Code's hook is the one agn installs per repo. In that same
`.claude/settings.local.json`, agn also sets `statusLine` to a command of its own, which is how
agn captures the rate-limit percentages Claude Code sends to its status line. agn sets the same
command in `~/.claude/settings.json`, so every Claude Code session reports and not only the ones
agn starts. A status line you already had is wrapped: it runs on the same payload and keeps
drawing, and `~/.agnostic/hooks/claude-statusline-original.json` holds the entry agn replaced. Set
`hooks: {claude_statusline: repo}` to keep agn out of `~/.claude/settings.json`. One you wrote
into a repo's own `settings.local.json` is left alone. See [Limits](usage.md#limits).

Every other agent keeps its hooks in one file per user, and agn prints one line to stderr naming
the file it wrote:

| Agent | File |
|---|---|
| Gemini CLI | `~/.gemini/settings.json` |
| Factory Droid | `~/.factory/settings.json` |
| Cursor Agent | `~/.cursor/hooks.json` |
| Kimi CLI | `~/.kimi-code/config.toml` |
| Devin CLI | `~/.config/devin/config.json` |
| OpenClaude | `~/.openclaude/settings.json` |
| Command Code | `~/.commandcode/settings.json` |

Gemini and Cursor have no permission hook agn can read without answering the question for you, so a
permission prompt in either shows as running until you answer it. Devin imports `~/.claude` hooks
unless its `read_config_from` says otherwise, so a repo that also has agn's Claude Code hook reports
each Devin turn twice; agn acts on the first report and ignores the second. agn writes JSON, so a
Devin `config.json` with comments in it is refused with the entries to paste in by hand rather than
rewritten without them.

Grok CLI and GitHub Copilot CLI each read every hook file in one directory, so agn writes one
file of its own there: `~/.grok/hooks/agn.json` and `~/.copilot/hooks/agn.json`. Nothing else in
those directories is read or changed. `agn hooks install` rewrites each file whole; delete the file
to remove the hook.

Pi, OMP, OpenCode and Mimo Code have no hook config file. Each loads code at start instead, so
agn writes one file per agent: `~/.pi/agent/extensions/agn-status.ts`,
`~/.omp/agent/extensions/agn-status.ts`, `~/.config/opencode/plugins/agn-status.js` and
`~/.config/mimocode/plugins/agn-status.js`. Every one of them starts with the line
`// agn-managed: rewritten by agn hooks install; edits here are replaced`: agn replaces a file
only while that line is there, and refuses a file of the same name that you wrote. Delete the file
to remove the hook, and restart the agent - extensions and plugins load when it starts.

Codex gates hooks on a trust hash it keeps in `~/.codex/config.toml`. agn writes that hash itself, in a block marked with `# >>> agn hooks`, so status works from the first run; if Codex ever reports the hook as untrusted, run `/hooks` in Codex and approve it.

After installing, run:

```bash
agn doctor
```

You should see each agent you have installed, with its version, login state and support:

| Support | What agnostic does |
|---|---|
| `full` | Installs a hook, shows the live status, and counts tokens and cost from the agent's transcripts |
| `status` | Installs a hook and shows the live status; no token count |
| `basic` | Starts the agent and attaches to it; the task is running until the agent exits |

The `usage` column says where each agent's tokens come from:

| Usage | Where the tokens come from |
|---|---|
| `transcripts` | Files the agent writes on this machine, which agnostic reads |
| `hook` | The agent's own hook payload, which carries the counts it writes nowhere else |
| `not available` | Nothing on this machine records them. See [Usage](usage.md#not-available) |

Agents that are not installed are named on one `not installed:` line under the table. "Unknown"
means agnostic couldn't verify login - start the agent once by hand and re-run. `agn doctor
--verbose` adds the PATH agnostic searched, which the plain command prints only when an agent you
named is missing.

agnostic asks each agent for its model list when the daemon starts, on every catalog check -
the daily one and `agn catalog update` run by hand - when the agent's own binary or login file
changes, and on every `agn doctor`.

## The daemon

One local daemon owns the task database, detection and the running sessions. The first `agn`
command starts it, and it keeps running after your shell exits. `agn daemon status` says whether it
is up, `agn daemon stop` ends it, and `agn daemon restart --force` replaces one that is alive but no
longer answering. `--port <n>` on `start` or `restart` overrides the port in `~/.agnostic/config.yaml`.
[Self-host](self-host.md) covers a machine that stays on: a Mac, a Linux box, or the container image.

The daemon sees the environment of whatever started it. Export provider keys before your first `agn`
command of the session, or run `agn daemon restart` after exporting one.

### Run it as a service

`agn daemon install` makes launchd (macOS) or systemd (Linux) start the daemon at login and restart
it after a crash. Run it from the shell whose `PATH` finds your agents and tmux:

```bash
agn daemon install              # writes the unit file, loads it, waits for the daemon
agn daemon install --dry-run    # prints the file and the commands, and changes nothing
agn daemon install --port 7500  # also writes port: 7500 to ~/.agnostic/config.yaml
agn daemon status               # adds a line: service: launchd dev.agnostic.agnd, loaded, pid 812
agn daemon uninstall            # stops the daemon and removes the unit file
```

The unit file is `~/Library/LaunchAgents/dev.agnostic.agnd.plist` on macOS and
`~/.config/systemd/user/agnd.service` on Linux. A daemon you started from a terminal is stopped
first; its tasks keep running in tmux and the new daemon reattaches to them. Uninstall keeps the
logs and `config.yaml`.

While the service is installed:

- `agn daemon stop` stops the daemon. launchd and systemd do not restart it; the next login, the
  next `agn daemon start` or the next `agn` command that needs the daemon starts it again.
- `agn daemon start` and `agn daemon restart` go through launchd or systemd, and so does the
  start that any other `agn` command makes when the daemon is not running.
- The port comes from `config.yaml`. `--port` on `start` or `restart` is refused; run
  `agn daemon install --port <n>` to change it.
- The daemon writes to `~/.agnostic/logs/agnd.log`, as it does when started from a terminal.

The unit file carries four variables from the shell you installed from: `PATH`, `HOME`, `LANG`
and `AGNOSTIC_HOME`. It carries no provider key; store provider keys with `agn secret set NAME` so
both a terminal daemon and the service daemon receive them (see [Connections and secrets](connections.md)).
Run `agn daemon install` again after you change `PATH`.

The unit file also records the path of the `node` binary you installed with. Version managers
such as nvm and fnm keep each Node version at its own path, so run `agn daemon install` again
after you upgrade or switch Node.

`agn daemon install` needs agn installed from the published `agnostic-dev` package or a built
bundle. From a source checkout run under tsx it refuses with `service-from-source`;
`agn daemon install --dry-run` still shows what it would write. On Linux, the unit writes its log
with systemd's `append:` output, which needs systemd 240 or newer.

`agn doctor` prints a `service:` line. On a system with neither launchd nor systemd it reads
`service: not available on this system`, and `agn daemon start` runs the daemon from a terminal.

On Linux, systemd stops user services when you log out. To keep the daemon running on a machine
you do not stay logged in to, run `loginctl enable-linger $USER` once.

## Register a repo

```bash
cd ~/code/my-repo
agn add .
agn init        # creates .ag/, seeding instructions.md from an existing CLAUDE.md or AGENTS.md
agn sync        # writes CLAUDE.md and AGENTS.md from .ag/instructions.md
```

Both generated files start with a comment saying they are generated, and both are meant to be committed: a clone without agn, and every worktree agn creates, then carries the same instructions. `agn sync --dry-run` prints what it would write without touching anything.

## GitHub (optional)

agnostic never merges for you. Creating a pull request from the workspace, or `agn pr <task>`, pushes the task branch and, if the `gh` CLI is installed and logged in (`gh auth login`), opens the PR directly and shows you the link. Without `gh`, it opens GitHub's compare page in your browser with the title filled in and the description on your clipboard. `agn doctor` shows whether `gh` is available.

agn pushes with git's own credentials and never force-pushes. HTTPS pushes work wherever git's credential helper does, including under the login service. ssh pushes need the ssh agent's socket: launchd gives the service's daemon the macOS agent, and systemd gives it none by default, so on Linux start the daemon from a shell that can already `git push`, or the push fails with git's authentication message.

A task started with `agn run --base <task>` opens its pull request against that task's branch rather than the base branch, so its diff holds only its own work. GitHub retargets it when the parent's PR merges.

## Editors for `agn open`

`agn open <task>` opens the task's worktree in an editor on this machine. agn looks for the editor's
command on the PATH the daemon was started with, then for its app bundle in `/Applications`,
`~/Applications`, `~/Applications/JetBrains Toolbox` and `/System/Applications/Utilities`. Nothing is
launched to find out whether it is installed.

The ids, in the order agn prefers them: `vscode`, `cursor`, `zed`, `idea`, `webstorm`, `pycharm`,
`goland`, `rustrover`, `clion`, `phpstorm`, `rubymine`, `xcode`, `iterm`, `terminal`. `--editor` also
takes `code` for `vscode`.

```bash
agn open <task>                  # the editor from config.yaml, or the first agn detects
agn open <task> --editor zed     # this once, in Zed
```

## Configuration

`~/.agnostic/config.yaml` holds the settings for this machine. Every key is optional:

| Key | What it does |
|---|---|
| `port` | The port the daemon listens on; 7431 by default. `--port` on `agn daemon start` or `restart` wins over it, except under the login service, where `agn daemon install --port <n>` writes it. |
| `editor` | Which editor `agn open` uses, as one of the ids above. Absent means the first editor agn detects. |
| `catalog_check` | Whether agnostic checks once a day for a newer benchmark catalog, which is its only outbound call. Absent means yes; `false` turns it off and leaves `agn catalog update` working. |
| `spec_writer` | The profile that writes specs in the workspace's spec step, as a full profile id. Absent means agn picks the cheapest model your subscription already covers. |
| `hooks` | `claude_statusline`, either `user` or `repo`. `user`, the default, puts agn's status-line command in `~/.claude/settings.json`, so every Claude Code session reports its plan's rate limit. `repo` keeps agn out of that file: only the sessions agn starts report, and your own entry goes back on the next task launch or `agn hooks install`. |
| `appearance` | `theme`, one of `rosewood`, `claudette`, `slate`, `paper`, `ink`, `moss`, `carbon`, `dusk`; and `mode`, one of `dark`, `light`, `system`. Defaults: `rosewood` and `system`. |
| `terminal` | `font`, the name of a monospaced family installed on this machine, used by the workspace's terminal panes; and `size` in px, 8 to 32. Absent `font` means the page's own mono stack; `size` defaults to 13. |
| `catalog_stale_days` | How many days old the benchmark catalog may be before the workspace says so above the terminal, 1 to 365. Defaults to 7. |
| `spec_first` | What the New task tab's "Write the spec first" toggle starts as. Defaults to `false`. |
| `notifications` | `queue`: when `true`, the Mac app posts a notification when something joins the queue (see [bots.md](bots.md#what-needs-you)). Defaults to `false`. |
| `secrets` | `store`: `keychain` or `file`. Absent means the login Keychain on macOS and `~/.agnostic/secrets/` (mode `0600`) elsewhere; see [Connections and secrets](connections.md). |
| `budget` | `daily_usd` and `weekly_usd`, a ceiling in dollars over what agn priced in the calendar day and the Monday-based week: API-key and credits runs, and a run whose billing agn could not determine. Subscription and local runs never count. A cost the agent wrote itself (Pi, OMP, OpenCode, fx) is kept, because the provider billed it, and it counts toward the budget. At 80% `agn run`, the New task tab and the usage bar warn; at 100% a run or handoff onto an API-key or credits profile is refused unless you pass `--ignore-budget`. Resume is never refused. |

```yaml
port: 7431
editor: cursor
catalog_check: false
spec_writer: claude-code:haiku:native
budget:
  daily_usd: 5
  weekly_usd: 20
hooks:
  claude_statusline: repo
appearance:
  theme: slate
  mode: dark
terminal:
  font: IBM Plex Mono
  size: 14
catalog_stale_days: 3
spec_first: true
```

An unknown key or an unknown editor id is an error, not a silent default.

The workspace's Settings dialog writes `editor`, `spec_writer`, `hooks`, `appearance`, `terminal`,
`catalog_stale_days`, `spec_first` and `notifications`. It writes `plans` through `agn doctor`, which re-detects. A
key left at its default is not written back. The dialog does not write `port`, because the daemon has
already bound a port by the time the dialog can ask; edit it by hand or with `agn daemon install --port <n>`.
