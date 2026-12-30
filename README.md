<h1 align="center">agnostic</h1>

<p align="center">
  <strong>One workspace above every coding agent.</strong><br/>
  Run Claude Code, Codex, Pi, OpenCode and the rest from one place, each task in its own worktree, and know which one to use.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT" />
  <img src="https://img.shields.io/badge/platform-macOS%20%C2%B7%20Linux%20(best%20effort)-lightgrey" alt="Platform: macOS, Linux best effort" />
  <img src="https://img.shields.io/badge/node-22%2B-brightgreen" alt="Node 22 or newer" />
</p>

<p align="center">
  <img src="docs/assets/workspace.png" alt="The agnostic workspace: repos and tasks in the sidebar, the selected task in the centre, one usage cell per plan along the bottom" width="960" />
</p>

agnostic is a local-first workspace for the coding agents you already have. Describe a task; agnostic recommends an agent and model, creates a git worktree, starts the agent's own CLI in it, and shows every running session across your repos in one window. Nothing is proxied: your agents, your logins, your keys, on your machine.

## What it does

- **Bring your own agent.** Claude Code, Codex, Pi, OpenCode, Kimi, local models, anything with a CLI. Your subscriptions and keys; agnostic never sits between you and the vendor.
- **Recommendations, not leaderboards.** One pick per task with a reason, a confidence label and the benchmarks behind it, limited to agents you can run.
- **One worktree per task.** Two tasks on one repo never share a working tree. Read the diff, open it in your editor, create the PR.
- **Native sessions.** Plan mode, approvals, permissions and subagents happen in the agent's own UI. agnostic renders the session; it does not replace it.
- **One project context.** Maintain `.ag/instructions.md`; `agn sync` writes `CLAUDE.md` and `AGENTS.md` from it, and `.ag/mcp.yaml` into each agent's MCP config.
- **Hand off and compare.** Pass a task to another agent with a structured note, or run one prompt on several agents side by side and keep one.
- **Usage and cost.** Tokens and cost per task, and every plan's usage in one bar.
- **Local, free, MIT.** No server, no account, no telemetry. The one outbound call is a daily check for a newer benchmark catalog; `catalog_check: false` in `~/.agnostic/config.yaml` turns it off. See [What leaves your machine](#what-leaves-your-machine).

## What leaves your machine

- agn makes one outbound call: the daily check for a newer catalog version, against the catalog repo. `catalog_check: false` in `~/.agnostic/config.yaml` turns it off.
- No telemetry, no account, no server of ours.
- Your agents talk to their own providers with your logins or keys. agn starts them and reads the files they write on this machine. What they send is between you and that provider.
- A connection (an MCP server you add) is called by the agent, not by agn.
- `agn remote` is not in this release yet. When it ships, `agn remote enable` configures a proxy you run (Tailscale) in front of a daemon that still listens on `127.0.0.1`. The proxy forwards `/mcp` alone, to clients holding a token you issued.
- Everything agn stores is under `~/.agnostic` and the memory folder you chose.

## Install

Mac app for Apple silicon: [the dmg is on the Releases page](https://github.com/pkarnati2004/agnostic/releases/latest), signed with a Developer ID and notarized. Open it and drag agnostic to Applications. Needs tmux: `brew install tmux`.

```bash
npm i -g agnostic-dev            # puts `agn` on your PATH
agn doctor                       # which agents you have, and whether they are logged in
agn add ~/code/my-repo           # register a repo
agn ui                           # open the workspace
agn daemon install               # optional: start the daemon at login (launchd or systemd)
```

Requirements: macOS (Linux best effort), Node 22+ for the npm install, git, tmux 3.3+, and at least one coding agent installed and logged in. [docs/setup.md](docs/setup.md) covers each agent, and its "From a checkout" note covers running agn from a clone.

## How it works

**1. Describe the task.** New task in the workspace, or `agn run "add invitation links"`. agnostic classifies the task and shows its pick: the agent and model, why, and how much evidence stands behind the reason. Keep it or choose another.

<p align="center">
  <img src="docs/assets/new-task.png" alt="The New task card: the prompt, the recommended profile, the alternative, and the evidence behind the pick" width="800" />
</p>

**2. Watch, and step in when asked.** The task runs in its own worktree, in the agent's own CLI, inside the workspace. Tasks waiting for an answer are listed under "Needs you". `agn attach` joins the same session from any terminal.

**3. Review and merge.** The Changes column lists what the task changed, unstaged, staged and committed. Open the worktree in your editor, ask the agent to commit, create the PR. Hand the task to another agent if the first one stalls.

## Workspace

<p align="center">
  <img src="docs/assets/settings.png" alt="Settings, Appearance: eight themes, each with its own fonts, and a dark, light or system mode" width="800" />
</p>

- **Command palette** (`⌘K`): every action on the selected task, and agnostic's own commands.
- **Themes.** Eight, with bundled open-licence fonts; dark, light or system.
- **Settings** for agents and profiles, plans and keys, recommendations, worktrees, the daemon and the terminal, all saved to `~/.agnostic/config.yaml`, which the CLI reads too.

## CLI

The workspace and the CLI talk to the same daemon, so anything you can click you can type.

```bash
agn run "add invitation links"     # worktree, branch, agent; the pick from agn recommend
agn status                         # every task across your repos
agn attach <task>                  # join the session in your terminal
agn handoff <task> --to codex      # stop, write a note, continue with another agent
agn compare "fix the flaky test"   # one prompt on several agents, then pick one
agn usage                          # today and this week, per plan
agn mcp                            # agnostic's commands as MCP tools for an agent
agn mcp clients add <name>         # issue a scoped token for a remote MCP client on /mcp
agn remote enable                  # forward /mcp over your tailnet via Tailscale Serve
agn connect add linear --url ...   # machine-level MCP server shared across repos and bots
agn secret set LINEAR_API_KEY      # store a credential in Keychain or 0600 file
agn daemon install                 # start the daemon at login and after a crash
```

The full list is in [docs/cli.md](docs/cli.md).

## Supported agents

| Support | Agents |
|---|---|
| Status, usage, recommendations | Claude Code, Codex, Pi, OpenCode, OMP |
| Status hook | Gemini CLI, Cursor Agent, Copilot CLI, Kimi CLI, Factory Droid, Devin CLI, Grok CLI, Mimo Code, OpenClaude, Command Code |
| Launch and attach | Any other CLI agent, with `agn run --harness other:<binary>` |

Model overrides (Kimi in Claude Code, a local model in Codex, anything through OpenRouter) go through each agent's own mechanism with your own keys. See [docs/models.md](docs/models.md).

## Documentation

- [Setup: installing and logging into agents](docs/setup.md)
- [CLI reference](docs/cli.md)
- [Workspace](docs/workspace.md)
- [Models and providers: OpenRouter, Kimi, local models](docs/models.md)
- [Project context: `.ag/` and `agn sync`](docs/project-context.md)
- [Connections and secrets: machine MCP servers and credentials](docs/connections.md)
- [Memory: a folder of notes every repo task reads](docs/memory.md)
- [Bots: saved instructions an agent runs on demand](docs/bots.md)
- [Schedules: bot runs that start on their own](docs/schedules.md)
- [Self-host: a machine that stays on, bare or in a container](docs/self-host.md)
- [Workflows: the roles a repo's pipeline runs](docs/workflows.md)
- [Recommendations: how the catalog works](docs/recommendations.md)
- [Usage and cost: what agn counts](docs/usage.md)
- [Catalog: what it holds, how it updates](docs/catalog.md)
- [MCP: agn's commands as tools for an agent](docs/mcp.md)
- [Remote access: `/mcp` on your tailnet](docs/remote.md)
- [Troubleshooting](docs/troubleshooting.md)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Code is MIT; [PROVENANCE.md](PROVENANCE.md) says what was adapted from elsewhere.
