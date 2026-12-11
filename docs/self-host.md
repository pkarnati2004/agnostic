# Self-host: a machine that stays on

To run agnostic on a machine that stays on, pick the machine (a Mac, a Linux box or VPS, or the container image on Linux), install agn, sign your agents in on that machine, run `agn daemon install` so the daemon starts at boot, and turn off sleep. Then run `agn doctor --remote`: it checks each of those steps, names what is missing with a hint, and ends with `ready: yes` when the machine can serve.

The daemon on that machine listens on `127.0.0.1` only, as it does on a laptop. Other devices reach it through a proxy you run, described in [Reaching it from other devices](#reaching-it-from-other-devices).

## A Mac that stays on

Install Node 22, git and tmux as in [Setup](setup.md#prerequisites), then:

```bash
npm i -g agnostic-dev
agn daemon install          # launchd starts the daemon at login and after a crash
sudo pmset -c sleep 0       # never sleep while on the charger
agn doctor --remote
```

`pmset -c` sets the charger's settings. `agn doctor --remote` reads the settings of the power source in use when it runs, so run it with the charger connected.

A MacBook sleeps when the lid closes, whatever `pmset` says. Keep the lid open, or attach a display, keyboard and power.

On a desktop Mac, the same setting is "Prevent automatic sleeping when the display is off" under System Settings > Energy.

launchd starts the daemon at login. Turn on automatic login for that user, or sign in once after each restart.

## A Linux box or VPS, bare

Install Node 22 from https://nodejs.org or your distribution, and tmux 3.3+ and git (`sudo apt install tmux git` on Debian and Ubuntu). Then, as the user that will own the tasks:

```bash
npm i -g agnostic-dev
agn daemon install                    # a systemd user service
loginctl enable-linger $USER          # keep the service running when you log out
sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target
agn doctor --remote
```

The `mask` command stops systemd from putting the machine to sleep. A VPS does not sleep, but `agn doctor --remote` reads `awake` as `ok` only when `sleep.target` and `suspend.target` are masked, so run the command there too. It changes nothing else on a VPS.

On a Linux machine without systemd, `agn daemon install` is not available. Start the daemon with `agn daemon start`; it keeps running after the shell exits. `agn doctor --remote` reads `service` as `n/a` and `awake` as `warn` there.

## The container image

The image runs the daemon on Linux with Docker Compose. It holds Node 22, tmux, git and agn, and runs as the user `node` (uid 1000). It holds no agent: you install the ones you want inside it, and they stay in the home volume.

The image is not published to a registry yet. Build it from a checkout, which needs Node 22, pnpm and Docker on the machine:

```bash
git clone https://github.com/pkarnati2004/agnostic && cd agnostic
pnpm install
pnpm pack:npm                         # writes build/npm/agnostic-dev-<version>.tgz
mkdir -p memory repos
sudo chown -R 1000:1000 memory repos  # the container's user writes to both
docker compose build
docker compose up -d
docker compose exec agn agn doctor
```

`compose.yaml` in the checkout:

```yaml
services:
  agn:
    build: .
    init: true
    restart: unless-stopped
    network_mode: host
    volumes:
      - agn-home:/home/node
      - ${AGN_MEMORY:-./memory}:/home/node/agnostic-memory
      - ${AGN_REPOS:-./repos}:/home/node/repos
volumes:
  agn-home: {}
```

With `network_mode: host` the daemon's `127.0.0.1:7431` is the host's loopback address. A program on the host reaches it there, and nothing off the machine does. Host networking works on Linux only.

Install an agent and sign it in, inside the container:

```bash
docker compose exec agn npm i -g @anthropic-ai/claude-code
docker compose exec agn claude        # sign in once, then exit
```

`npm i -g` inside the container installs to `/home/node/.npm-global`, which is in the home volume, so the agent stays installed when the container is replaced. [Signing the agents in](#signing-the-agents-in-on-that-machine) covers sign-in without a browser.

Set up the memory folder and add a repo. Clone the repo into `./repos` on the host, then:

```bash
docker compose exec agn agn memory init
docker compose exec agn agn add /home/node/repos/<name>
docker compose exec agn agn doctor --remote
```

`agn memory init` with no path uses `/home/node/agnostic-memory`, which is the `./memory` folder on the host. To keep memory or repos somewhere else, set `AGN_MEMORY` or `AGN_REPOS` to a host path before `docker compose up`. A folder you clone into `./repos` later needs `sudo chown -R 1000:1000` too if the container cannot write to it.

To update, pull the checkout and build again:

```bash
git pull
pnpm install && pnpm pack:npm
docker compose build
docker compose up -d
```

Once an image is published, the update is `docker compose pull`, then `docker compose up -d`.

Where the state lives:

| What | Where |
|---|---|
| Task database, token, logs, `config.yaml` | `/home/node/.agnostic` in the `agn-home` volume |
| Each agent's login and settings | `/home/node/.claude`, `/home/node/.codex` and so on, in the `agn-home` volume |
| Agents you installed | `/home/node/.npm-global`, in the `agn-home` volume |
| Memory folder | `./memory` on the host, or `AGN_MEMORY` |
| Repos | `./repos` on the host, or `AGN_REPOS` |

`docker compose down` keeps the volume. `docker compose down -v` deletes it, with every login and the task database.

`config.yaml` sets the port and the daily catalog check, as on any machine ([Setup](setup.md#configuration)). For a box with no outbound network, turn the check off and restart:

```bash
docker compose exec agn sh -c 'echo "catalog_check: false" >> ~/.agnostic/config.yaml'
docker compose restart agn
```

## Signing the agents in on that machine

The machine is yours and the login is yours. Whether that machine may be a server, a VM or a container is each provider's rule, not agnostic's; read the terms you accepted before you sign in there. agnostic stores none of the login: each CLI keeps its own under your home.

Most of these machines have no browser. Each vendor has its own way to sign in without one. The column below describes each as the vendor documents it; confirm it on your version.

| Agent | Sign in without a browser on that machine | Terms |
|---|---|---|
| Claude Code | Run `claude` and choose to sign in. It prints a URL; open it on another device, sign in, and paste the code it shows back into the terminal. As documented by Anthropic; confirm on your version. | Anthropic [Consumer Terms](https://www.anthropic.com/legal/consumer-terms) and [Usage Policy](https://www.anthropic.com/legal/aup) |
| Codex | `codex login --device-auth` prints a URL and a code; open the URL on another device and enter the code. As documented by OpenAI; confirm on your version. | OpenAI [Terms of Use](https://openai.com/policies/terms-of-use) and [Usage Policies](https://openai.com/policies/usage-policies) |
| Pi, OpenCode and agents that use an API key | Set the provider's key as that agent's docs say ([Setup](setup.md#agents)) | The terms of the provider that issued the key |
| Every other agent | That agent's own docs | Its own terms |

In the container, run each command with `docker compose exec agn` in front.

## Reaching it from other devices

`agn remote` and `agn mcp clients` are not in this release yet. This section describes them as they will ship.

On a bare install, Tailscale forwards `/mcp` from your tailnet to the daemon:

```bash
agn remote enable                 # prints the https://<machine>.<tailnet>.ts.net/mcp address
agn mcp clients add <name>        # prints a token once; store it in the client's settings
```

In the container, run Tailscale on the host. With host networking, the host's `tailscale serve` reaches the container's daemon:

```bash
tailscale serve --bg --yes --https=443 --set-path /mcp http://127.0.0.1:7431/mcp
docker compose exec agn agn mcp clients add <name>
```

`tailscale serve --https=443 --set-path /mcp off` removes the forward.

In the client's MCP settings, add a server with the `/mcp` address and the header `Authorization: Bearer <token>`. Only `/mcp` is forwarded. The token works on `/mcp` only. [MCP](mcp.md) lists the tools a client gets.

The workspace page is not reachable through the proxy yet.

## Checking it

`agn doctor --remote` prints one line per check, a `hint:` line under each that needs fixing, and a summary. It prints five check lines until `agn remote` ships, and six after. On a Mac with nothing set up:

```
fail  service: not installed
      hint: agn daemon install
fail  awake: this machine sleeps after 10 min on this power source
      hint: sudo pmset -c sleep 0; keep the lid open or attach a display
fail  agents: no signed-in agent can run unattended
      hint: install claude-code or codex on this machine and sign in, then agn doctor
fail  memory: not set
      hint: agn memory init
ok    schedules: none
ready: no (4 to fix)
```

Each line is one of four states:

- `ok`: the check passed.
- `fail`: agn knows this is broken, and the hint names the fix.
- `warn`: agn could not read it; the machine still counts as ready.
- `n/a`: the check does not apply here, as in a container.

The summary counts `fail` lines only. The command exits 1 when any line is `fail`, so a script can test readiness. `--json` prints `{ ready, checks }`.

The lines:

- `service`: whether launchd or systemd runs the daemon. `ok` when the service is loaded and runs this daemon. `fail` with `agn daemon install` when no service is installed, and with `agn daemon start` when it is installed but not loaded. `warn` with `agn daemon restart` when the service is loaded but this daemon was started from a terminal. `warn` with `agn daemon status` when agn could not read the service's state. `n/a` in a container, where the container runtime restarts the daemon, and on a system with neither launchd nor systemd.
- `awake`: whether the machine can sleep. `ok` when sleep is off. `fail` when it can sleep, with the hint `sudo pmset -c sleep 0; keep the lid open or attach a display` on a Mac and `sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target` on Linux. `warn` when agn could not read the setting. `n/a` in a container, where the host decides.
- `remote`: whether `/mcp` is forwarded to the daemon. This line arrives with `agn remote`. `ok` names the address. `fail` names what is missing: Tailscale, its sign-in, or `agn remote enable`. `n/a` in a container, where Tailscale runs on the host.
- `agents`: whether an agent that can run unattended is installed and signed in. `ok` reads, for example, `claude-code signed in and can run unattended`. `fail` when none is; with none installed the hint is `install claude-code or codex on this machine and sign in, then agn doctor`, and with one installed but signed out it names that agent. `warn` with `start it once by hand, then agn doctor` when agn cannot tell whether the agent is signed in.
- `memory`: whether the memory folder is set and exists. `fail` with `agn memory init` when it reads `not set`. `fail` with `create it, or agn memory init <path>` when it reads `<path> is set but missing`.
- `schedules`: how many schedules there are and whether any has a problem. `warn` with `agn schedule list` when one does.

In the container, set up, the output reads:

```
n/a   service: the container runtime restarts agnd
n/a   awake: the host decides; see docs/self-host.md
ok    agents: claude-code signed in and can run unattended
ok    memory: /home/node/agnostic-memory
ok    schedules: none
ready: yes
```

For the container, check the host's sleep setting yourself, with the Linux steps above.

## What leaves the machine

agn itself makes one outbound call, the daily catalog check, which `catalog_check: false` turns off. Your agents talk to their own providers with your logins and keys. The README's [What leaves your machine](../README.md#what-leaves-your-machine) lists each case.
