#!/usr/bin/env bash
# The TESTING.md smoke run for the current phase. Later chunks append their steps here.
set -euo pipefail

AGNOSTIC_HOME="$(mktemp -d)"
export AGNOSTIC_HOME
WORK="$(mktemp -d)"
trap 'rm -rf "$AGNOSTIC_HOME" "$WORK"' EXIT
# Every config.yaml here turns the daily catalog check off, so no daemon the smoke starts fetches
# the published catalog. Only the catalog update step below turns it back on, against loopback.
write_config() {
  { printf "$@"; printf 'catalog_check: false\n'; } > "$AGNOSTIC_HOME/config.yaml"
}
write_config ''

echo "smoke: core unit tests"
pnpm vitest run --project core

echo "smoke: ledger unit tests"
pnpm vitest run --project ledger

echo "smoke: catalog unit tests"
pnpm vitest run --project catalog

echo "smoke: usage unit tests"
pnpm vitest run --project usage

echo "smoke: registry unit tests"
pnpm vitest run --project registry

echo "smoke: recommender unit tests"
pnpm vitest run --project recommender

echo "smoke: daemon unit tests"
pnpm vitest run --project daemon

echo "smoke: sync unit tests"
pnpm vitest run --project sync

echo "smoke: cli unit tests"
pnpm vitest run --project cli

echo "smoke: the built CLI entry is executable"
# `npm link` runs packages/cli/dist/main.js itself, and tsc writes it without the bit, so the
# build sets it: without this `agn` is "permission denied" for anyone who installs the package.
pnpm build > /dev/null
test -x packages/cli/dist/main.js

echo "smoke: workspace page unit tests"
pnpm vitest run --project ui

echo "smoke: executor-tmux against a real tmux on a private socket"
command -v tmux > /dev/null || {
  echo "tmux is not installed: brew install tmux (macOS) or apt install tmux (Linux)" >&2
  exit 1
}
TMUX_VERSION="$(tmux -V | awk '{print $2}')"
case "$TMUX_VERSION" in
  next | master) ;;
  *)
    TMUX_MINOR="${TMUX_VERSION#*.}"
    if [ "${TMUX_VERSION%%.*}" -lt 3 ] ||
      { [ "${TMUX_VERSION%%.*}" -eq 3 ] && [ "${TMUX_MINOR%%[!0-9]*}" -lt 2 ]; }; then
      echo "agn needs tmux 3.2 or newer, found $TMUX_VERSION" >&2
      exit 1
    fi
    ;;
esac
# The integration tests are the smoke: they launch the fake agent under tmux, check it is alive,
# read the exit the pane-died hook wrote, and clean the worktree. They never touch the default socket.
pnpm vitest run --project executor-tmux

echo "smoke: agnd start/status/stop round trip"
# PATH holds node's bin dir only, so detection finds no harness and no probe runs a real CLI.
AGND=(node --import tsx packages/daemon/src/main.ts)
# A key in the daemon's own environment, so the doctor body below can be checked for its value.
AGN_SMOKE_SECRET="smoke-secret-value"
PATH="$(dirname "$(command -v node)")" OPENROUTER_API_KEY="$AGN_SMOKE_SECRET" \
  "${AGND[@]}" start --port 0
PATH="$(dirname "$(command -v node)")" "${AGND[@]}" status
test -f "$AGNOSTIC_HOME/daemon.json"
test -f "$AGNOSTIC_HOME/logs/agnd.log"

PORT="$(node -e "process.stdout.write(String(require('$AGNOSTIC_HOME/daemon.json').port))")"
TOKEN="$(cat "$AGNOSTIC_HOME/auth-token")"
curl -fsS "http://127.0.0.1:$PORT/health" > /dev/null
curl -fsS -H "Authorization: Bearer $TOKEN" "http://127.0.0.1:$PORT/repos" > /dev/null
curl -fsS -X POST -H "Authorization: Bearer $TOKEN" "http://127.0.0.1:$PORT/doctor" > /dev/null

echo "smoke: doctor reports which key variables are set, and never one's value"
curl -fsS -X POST -H "Authorization: Bearer $TOKEN" "http://127.0.0.1:$PORT/doctor" \
  > "$AGNOSTIC_HOME/doctor.json"
grep -q '"keys":\[' "$AGNOSTIC_HOME/doctor.json"
grep -q '"tmux":{"version":' "$AGNOSTIC_HOME/doctor.json"
grep -q '"name":"OPENROUTER_API_KEY","set":true' "$AGNOSTIC_HOME/doctor.json"
if grep -q "$AGN_SMOKE_SECRET" "$AGNOSTIC_HOME/doctor.json"; then
  echo "smoke: the doctor body carried the value of an API key" >&2
  exit 1
fi

echo "smoke: the config route reads and writes ~/.agnostic/config.yaml"
CONFIG_URL="http://127.0.0.1:$PORT/config"
patch_config() {
  curl -fsS -X PATCH -H "Authorization: Bearer $TOKEN" -H "content-type: application/json" \
    -d "$1" "$CONFIG_URL"
}
patch_config '{"appearance":{"theme":"ink"},"terminal":{"size":14}}' | grep -q '"theme":"ink"'
patch_config '{"appearance":{"theme":"ink"},"terminal":{"size":14}}' | grep -q '"size":14'
curl -fsS -H "Authorization: Bearer $TOKEN" "$CONFIG_URL" | grep -q '"theme":"ink"'
curl -fsS -H "Authorization: Bearer $TOKEN" "$CONFIG_URL" | grep -q '"size":14'
curl -fsS -H "Authorization: Bearer $TOKEN" "$CONFIG_URL" | grep -q '"file"'
grep -q 'theme: ink' "$AGNOSTIC_HOME/config.yaml"
# A patch of another key keeps the theme: the file is merged, never replaced.
patch_config '{"editor":"cursor"}' > /dev/null
curl -fsS -H "Authorization: Bearer $TOKEN" "$CONFIG_URL" | grep -q '"theme":"ink"'
patch_config '{"catalogStaleDays":3,"specFirst":true}' > /dev/null
curl -fsS -H "Authorization: Bearer $TOKEN" "$CONFIG_URL" | grep -q '"catalogStaleDays":3'
curl -fsS -H "Authorization: Bearer $TOKEN" "$CONFIG_URL" | grep -q '"specFirst":true'
grep -q 'catalog_stale_days: 3' "$AGNOSTIC_HOME/config.yaml"
test "$(curl -s -o /dev/null -w "%{http_code}" -X PATCH -H "Authorization: Bearer $TOKEN" \
  -H "content-type: application/json" -d '{"catalogStaleDays":0}' "$CONFIG_URL")" = "400"
test "$(curl -s -o /dev/null -w "%{http_code}" -X PATCH -H "Authorization: Bearer $TOKEN" \
  -H "content-type: application/json" -d '{"theme":"x"}' "$CONFIG_URL")" = "400"
test "$(curl -s -o /dev/null -w "%{http_code}" "$CONFIG_URL")" = "401"

PATH="$(dirname "$(command -v node)")" "${AGND[@]}" stop
test ! -f "$AGNOSTIC_HOME/daemon.json"

echo "smoke: agn round trip, from no daemon to two registered repos"
# The CLI runs from source like agnd above. Each agn call sees an empty PATH, so the daemon it
# starts detects no harness and probes no real CLI; node itself is found by its absolute path.
NODE="$(command -v node)"
EMPTY="$AGNOSTIC_HOME/empty-bin"
mkdir -p "$EMPTY"
# A home of its own from the first call: the daemon reads transcript directories under HOME when a
# task closes and when usage is asked for - which `agn run` now does for its budget line - and a
# smoke run must never read the author's, nor record it in this run's ledger.
EARLY_HOME="$WORK/early-home"
mkdir -p "$EARLY_HOME"
agn() {
  HOME="$EARLY_HOME" PATH="$EMPTY" "$NODE" --import tsx --conditions development packages/cli/src/main.ts "$@"
}
# A port nothing is listening on, so a daemon the author is already running keeps its own. The
# CLI never reads this file: it learns the port from the daemon.json that agnd writes.
FREE_PORT="$("$NODE" -e "const s=require('net').createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>process.stdout.write(String(p)))})")"
write_config 'port: %s\n' "$FREE_PORT"

if agn daemon status; then echo "smoke: daemon status answered with no daemon running" >&2; exit 1; fi
agn repos | grep -q "^no repos yet"
agn daemon status | grep -q "^running"

echo "smoke: the login service is reported, shown by a dry run, and never written by one"
# HOME is this run's own, so a unit file the dry run wrongly wrote would land there and fail below.
agn daemon status | grep -q "^service: not installed"
agn daemon install --dry-run | grep -q "^would write .*agnd"
agn daemon install --dry-run | grep -q "<string>run</string>\|ExecStart=.* run$"
test ! -e "$EARLY_HOME/Library/LaunchAgents/dev.agnostic.agnd.plist"
test ! -e "$EARLY_HOME/.config/systemd/user/agnd.service"
if agn daemon uninstall 2> "$WORK/uninstall.txt"; then echo "smoke: uninstall succeeded with no service installed" >&2; exit 1; fi
grep -q "not installed as a login service" "$WORK/uninstall.txt"
# This agn runs from source under tsx, so a real install is refused before launchctl or systemctl
# is asked anything; it is the one real-install path smoke can run without touching the machine.
if agn daemon install 2> "$WORK/install-source.txt"; then echo "smoke: install from source succeeded" >&2; exit 1; fi
grep -q "running from source" "$WORK/install-source.txt"
grep -q "still works" "$WORK/install-source.txt"
test ! -e "$EARLY_HOME/Library/LaunchAgents/dev.agnostic.agnd.plist"
test ! -e "$EARLY_HOME/.config/systemd/user/agnd.service"
agn daemon status | grep -q "^running"

mkdir -p "$WORK/gitrepo" "$WORK/plain"
git -C "$WORK/gitrepo" init -q
agn add "$WORK/gitrepo" | grep -q "^added gitrepo (git) "
agn add "$WORK/plain" | grep -q "^added plain (folder) "
test "$(agn repos | wc -l)" -eq 3
agn repos --json > "$WORK/repos.json"
"$NODE" -e "const { repos } = require('$WORK/repos.json'); if (repos.length !== 2) { throw new Error('expected two repos'); }"

# A closed repo keeps its row and its history, and leaves the list until it is opened again.
GITREPO_ID="$("$NODE" -e "
const { repos } = require('$WORK/repos.json');
const repo = repos.find((row) => row.name === 'gitrepo');
if (!repo) { throw new Error('gitrepo is not registered'); }
process.stdout.write(repo.id);
")"
agn repo close "$GITREPO_ID" | grep -q "^closed gitrepo $GITREPO_ID"
test "$(agn repos | wc -l)" -eq 2
test "$(agn repos --all | wc -l)" -eq 3
agn repos --all | grep -q "archived"
agn repo open "$GITREPO_ID" | grep -q "^opened gitrepo $GITREPO_ID"
test "$(agn repos | wc -l)" -eq 3

# A repo whose folder is gone is marked on the list and takes no new tasks; removing it deletes
# the worktrees agn made for it, and adding the path again brings the same row back (ADR 034).
PLAIN_ID="$("$NODE" -e "
const { repos } = require('$WORK/repos.json');
const repo = repos.find((row) => row.name === 'plain');
if (!repo) { throw new Error('plain is not registered'); }
process.stdout.write(repo.id);
")"
mv "$WORK/plain" "$WORK/plain-away"
agn repos | grep -q "plain.*(missing)"
if agn run "x" --repo "$PLAIN_ID" > "$WORK/run-missing.txt" 2>&1; then echo "smoke: run accepted a repo whose folder is gone" >&2; exit 1; fi
grep -q "agn repo remove" "$WORK/run-missing.txt"
mkdir -p "$AGNOSTIC_HOME/worktrees/$PLAIN_ID/t1"
agn repo remove "$PLAIN_ID" | grep -q "^removed plain $PLAIN_ID, worktrees of 1 task deleted"
test ! -d "$AGNOSTIC_HOME/worktrees/$PLAIN_ID"
test "$(agn repos --all | wc -l)" -eq 2
agn repo remove "$PLAIN_ID" | grep -q "no worktrees to delete"
mv "$WORK/plain-away" "$WORK/plain"
agn add "$WORK/plain" | grep -q "^added plain (folder) $PLAIN_ID$"
test "$(agn repos | wc -l)" -eq 3
agn repos | grep -qv "(missing)"

# Nothing is installed on this PATH, so the table has no rows, the harnesses agn supports are
# named on one not-installed line, gh is the only other row, and neither service nor tailscale is installed.
test "$(agn doctor | grep -c "not installed")" -eq 4
agn doctor | grep -q "^service: not installed (agn daemon install starts agnd at login)$"
agn doctor | grep -q "^remote: off (tailscale not installed)$"
agn doctor | grep -q "^not installed: claude-code, codex, .*(15)$"
agn doctor | grep -q "^tools: gh"
test "$(agn profiles | wc -l)" -eq 2

# The readiness checklist on the same bare machine: no service, no pmset or systemctl on the empty
# PATH, no agent, no memory folder yet. It is checked again below, once a memory folder is set.
echo "smoke: agn doctor --remote names what an always-on host is missing, and exits 1"
agn doctor --json | "$NODE" -e "
const { host, memory } = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
if (typeof host.platform !== 'string' || host.container !== false) { throw new Error('doctor carried no host'); }
if (memory.path !== null || memory.present !== false) { throw new Error('doctor carried a memory folder'); }
"
if agn doctor --remote > "$WORK/remote.txt"; then echo "smoke: doctor --remote exited 0 with nothing set up" >&2; exit 1; fi
grep -q '^fail  service: not installed$' "$WORK/remote.txt"
grep -q '^      hint: agn daemon install$' "$WORK/remote.txt"
grep -q '^warn  awake: could not read the sleep setting' "$WORK/remote.txt"
grep -q '^fail  remote: off (tailscale not installed)$' "$WORK/remote.txt"
grep -q '^fail  agents: no signed-in agent can run unattended$' "$WORK/remote.txt"
grep -q '^fail  memory: not set$' "$WORK/remote.txt"
grep -q '^ok    schedules: none$' "$WORK/remote.txt"
grep -q '^ready: no (4 to fix)$' "$WORK/remote.txt"
if grep -q '^harness' "$WORK/remote.txt"; then echo "smoke: doctor --remote printed the table" >&2; exit 1; fi
{ agn doctor --remote --json || true; } | "$NODE" -e "
const { ready, checks } = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
if (ready !== false || checks.length !== 6) { throw new Error('doctor --remote --json is not { ready: false, six checks }'); }
"

# No harness is installed here, so the table has no rows, and there is no plan to ask about.
agn doctor | head -1 | grep -q "^not installed:"
if agn doctor | grep -q "plan unknown for"; then echo "smoke: doctor asked for a plan with no harness installed" >&2; exit 1; fi
# The plan the user names is written to config.yaml, which keeps the port line it already had.
write_config 'port: 7439\n'
agn doctor --plan claude=max20 > /dev/null
grep -q "claude: max20" "$AGNOSTIC_HOME/config.yaml"
grep -q "port: 7439" "$AGNOSTIC_HOME/config.yaml"
agn doctor --json | "$NODE" -e "
const read = require('node:fs').readFileSync(0, 'utf8');
const { plans, planOptions } = JSON.parse(read);
if (plans.claude !== 'max20') { throw new Error('doctor did not report the plan it was given'); }
if (!planOptions.some((option) => option.vendor === 'claude')) {
  throw new Error('doctor offered no plans from the catalog');
}
"
# A plan agn does not bill for is a usage error; a plan the catalog does not know is recorded.
if agn doctor --plan nope=pro 2> "$WORK/plan-error.txt"; then echo "smoke: doctor took a plan for a vendor agn does not bill" >&2; exit 1; fi
grep -q "claude, chatgpt, google, xai, moonshot, cursor" "$WORK/plan-error.txt"
agn doctor --plan chatgpt=go > /dev/null
grep -q "chatgpt: go" "$AGNOSTIC_HOME/config.yaml"
# Google, xAI, Moonshot and Cursor take the same flag and come from the same catalog table.
agn doctor --plan google=ai-pro > /dev/null
grep -q "google: ai-pro" "$AGNOSTIC_HOME/config.yaml"
agn doctor --plan xai=supergrok > /dev/null
grep -q "xai: supergrok" "$AGNOSTIC_HOME/config.yaml"
agn doctor --json | "$NODE" -e "
const read = require('node:fs').readFileSync(0, 'utf8');
const { planOptions } = JSON.parse(read);
for (const vendor of ['google', 'xai', 'moonshot', 'cursor']) {
  if (!planOptions.some((option) => option.vendor === vendor)) {
    throw new Error(\`doctor offered no \${vendor} plans from the catalog\`);
  }
}
"
# The port line goes back: every daemon the rest of the smoke starts must stay off the real 7431,
# where the author's own daemon lives.
write_config 'port: %s\n' "$FREE_PORT"

if agn add "$WORK/nope" 2> "$WORK/add-error.txt"; then echo "smoke: add accepted a path that does not exist" >&2; exit 1; fi
grep -q "does not exist" "$WORK/add-error.txt"
if agn add "$WORK/nope" --json 2> "$WORK/add-error.json"; then echo "smoke: add --json accepted a path that does not exist" >&2; exit 1; fi
grep -q '"code":"path-not-found"' "$WORK/add-error.json"

echo "smoke: agn init and agn sync on a repo that already has a CLAUDE.md"
printf '# gitrepo\n\nRun the tests before you finish.\n' > "$WORK/gitrepo/CLAUDE.md"
agn init --repo "$WORK/gitrepo" > "$WORK/init.txt"
grep -q "^created .ag/instructions.md (from CLAUDE.md)$" "$WORK/init.txt"
grep -q "^next: agn sync$" "$WORK/init.txt"
cmp "$WORK/gitrepo/CLAUDE.md" "$WORK/gitrepo/.ag/instructions.md"

agn sync --dry-run --repo "$WORK/gitrepo" > "$WORK/sync-dry.txt"
grep -q "generated by agn sync" "$WORK/sync-dry.txt"
# Nothing is written on a dry run: CLAUDE.md is still the file agn init read.
cmp "$WORK/gitrepo/CLAUDE.md" "$WORK/gitrepo/.ag/instructions.md"

test "$(agn sync --repo "$WORK/gitrepo" | grep -c "^wrote \|^updated ")" -eq 2
head -n 1 "$WORK/gitrepo/CLAUDE.md" | grep -q "generated by agn sync"
head -n 1 "$WORK/gitrepo/AGENTS.md" | grep -q "generated by agn sync"
test "$(agn sync --repo "$WORK/gitrepo" | grep -c "^unchanged ")" -eq 2
cp "$WORK/gitrepo/AGENTS.md" "$WORK/agents-after-second-sync.md"
agn sync --repo "$WORK/gitrepo" > /dev/null
cmp "$WORK/gitrepo/AGENTS.md" "$WORK/agents-after-second-sync.md"

agn daemon stop | grep -q "^agnd stopped"
if agn daemon status; then echo "smoke: daemon status answered after the daemon stopped" >&2; exit 1; fi

echo "smoke: agn run, status, stop and clean against the fake agent under tmux"
# A private tmux tmpdir keeps the smoke off the author's own `agn` socket, and it has to be short:
# a unix socket path is capped near 104 bytes.
TMUX_TMPDIR="$(mktemp -d /tmp/agn-smoke-XXXXXX)"
export TMUX_TMPDIR
# The last command in an EXIT trap decides the script's exit code, so the kill cannot be the last
# one: by then the executor has usually reaped the sessions and tmux answers "no server running".
trap 'kill "${CATALOG_PID:-}" 2> /dev/null || true; PATH="$SMOKE_PATH" tmux -L agn kill-server 2> /dev/null || true; rm -rf "$AGNOSTIC_HOME" "$WORK" "$TMUX_TMPDIR" "${OPTOUT_HOME:-/nonexistent}"' EXIT

FAKEBIN="$WORK/fake-bin"
mkdir -p "$FAKEBIN"
# The fake agent fires its hooks through whatever command the installed config names, the way a
# real harness does, so the smoke exercises the install and not a command the smoke made up.
cat > "$WORK/hook-command.cjs" <<'EOF'
const { readFileSync } = require("node:fs");
try {
  const config = JSON.parse(readFileSync(process.argv[2], "utf8"));
  const entries = Object.values(config.hooks ?? {}).flat().flatMap((group) => group.hooks ?? []);
  const found = entries.find((entry) => typeof entry.command === "string");
  if (found) {
    process.stdout.write(found.command);
  }
} catch {}
EOF
# `claude` is the fake agent under another name; it answers --version itself so detection is quick.
{
  echo '#!/bin/sh'
  echo 'case "$1" in --version) echo 1.0.0; exit 0 ;; esac'
  # A bot's unattended run is `-p --output-format json` with the prompt on stdin: the bot fixture
  # answers it, and the prompt is kept for the bot steps to read.
  echo 'case "${3:-}" in json)'
  echo "  cat > $WORK/bot-prompt.txt"
  echo "  BOT_RESULT='smoke bot result' exec $PWD/tests/fixtures/bin/bot/claude \"\$@\" < $WORK/bot-prompt.txt ;;"
  echo 'esac'
  # The spec call is `-p --output-format text ...`; the model probe is `-p --input-format ...`.
  echo 'case "${2:-}" in --output-format)'
  echo "  cat > $WORK/spec-prompt.txt"
  echo "  printf '# Add a verbose flag\\n\\n## Spec\\n\\nAdd --verbose to the CLI.\\n\\n## Acceptance\\n\\n- [ ] the flag prints a line per step\\n'"
  echo '  exit 0 ;;'
  echo 'esac'
  echo "hook=\"\$(node '$WORK/hook-command.cjs' \"\$PWD/.claude/settings.local.json\" 2> /dev/null)\""
  echo 'if [ -n "$hook" ]; then'
  echo "  exec $PWD/tests/fixtures/fake-agent.sh --log $WORK/agent.log --hook-command \"\$hook\" \"\$@\""
  echo 'fi'
  echo "exec $PWD/tests/fixtures/fake-agent.sh --log $WORK/agent.log \"\$@\""
} > "$FAKEBIN/claude"
chmod +x "$FAKEBIN/claude"
# The editor `agn open` detects: it records the directory it was asked to open and exits.
{
  echo '#!/bin/sh'
  echo "echo \"\$@\" >> $WORK/code.log"
} > "$FAKEBIN/code"
chmod +x "$FAKEBIN/code"
# /usr/sbin is where macOS keeps lsof, which is how the executor reads a process's directory.
SMOKE_PATH="$FAKEBIN:$(dirname "$NODE"):$(dirname "$(command -v tmux)"):/usr/bin:/bin:/usr/sbin:/sbin"

# A home of its own: the daemon reads transcript directories under HOME when a task closes and
# when usage is asked for, and a smoke run must never read the author's.
USAGE_HOME="$WORK/usage-home"
mkdir -p "$USAGE_HOME/.claude/projects/-work-usage"
# A ~/.tmux.conf tmux cannot load, in place before the daemon starts its server: agn runs on its
# own config, so every step below has to work as if this file were not here.
printf 'set -g no-such-option 1\nbind-key -T nosuchtable "" nonsense\n' > "$USAGE_HOME/.tmux.conf"

agx() {
  HOME="$USAGE_HOME" PATH="$SMOKE_PATH" "$NODE" --import tsx --conditions development packages/cli/src/main.ts "$@"
}

mkdir -p "$WORK/runrepo" "$WORK/runfolder"
git -C "$WORK/runrepo" init -q
git -C "$WORK/runrepo" -c user.email=t@agn.test -c user.name=agn commit -q --allow-empty -m first
agx add "$WORK/runrepo" > /dev/null
agx add "$WORK/runfolder" > /dev/null

echo "smoke: agn recommend against the repo the fake agent runs in"
agx recommend "fix the flaky auth test" --repo "$WORK/runrepo" > "$WORK/recommend.txt"
grep -q "^Task: debug, small, risk: auth$" "$WORK/recommend.txt"
grep -q "^Recommended: claude-code:" "$WORK/recommend.txt"
grep -q "^Risk: touches auth" "$WORK/recommend.txt"
agx recommend "fix the flaky auth test" --repo "$WORK/runrepo" --json | grep -q '"taskClass"'

echo "smoke: agn sync writes .ag/mcp.yaml into each agent's own MCP config"
mkdir -p "$WORK/mcprepo"
git -C "$WORK/mcprepo" init -q
git -C "$WORK/mcprepo" -c user.email=t@agn.test -c user.name=agn commit -q --allow-empty -m first
agx add "$WORK/mcprepo" > /dev/null
agx init --repo "$WORK/mcprepo" > /dev/null
MCP_YAML="$WORK/mcprepo/.ag/mcp.yaml"
CODEX_TOML="$USAGE_HOME/.codex/config.toml"
printf 'servers:\n  db:\n    command: npx\n    args: ["-y", "@acme/db-mcp"]\n    env:\n      DATABASE_URL: $DATABASE_URL\n      LOG_LEVEL: info\n' > "$MCP_YAML"
agx sync --repo "$WORK/mcprepo" > "$WORK/mcp-sync.txt"
grep -q "^wrote .mcp.json$" "$WORK/mcp-sync.txt"
grep -q "^mcp db: .mcp.json, opencode.json, ~/.codex/config.toml$" "$WORK/mcp-sync.txt"
grep -q '"DATABASE_URL": "${DATABASE_URL}"' "$WORK/mcprepo/.mcp.json"
grep -q '"{env:DATABASE_URL}"' "$WORK/mcprepo/opencode.json"
# Codex keeps one config for the machine, so agn owns a block in it per repo.
grep -q '^\[mcp_servers.db\]' "$CODEX_TOML"
grep -q 'env_vars = \["DATABASE_URL"\]' "$CODEX_TOML"
agx sync --repo "$WORK/mcprepo" | grep -q "^unchanged .mcp.json$"

# A literal that looks like a secret is never written, and the other servers still go out.
printf '  issues:\n    command: gh-mcp\n    env:\n      GITHUB_TOKEN: ghp_0BcDeFgHiJkLmNoPqRsTuVwXyZ0123456789\n' >> "$MCP_YAML"
agx sync --repo "$WORK/mcprepo" > "$WORK/mcp-sync2.txt"
grep -q "looks like a secret" "$WORK/mcp-sync2.txt"
! grep -rq 'ghp_' "$WORK/mcprepo/.mcp.json" "$WORK/mcprepo/opencode.json" "$CODEX_TOML"
# The repo is committed below, and a committed secret is not what the launch step is testing.
printf 'servers:\n  db:\n    command: npx\n    args: ["-y", "@acme/db-mcp"]\n    env:\n      DATABASE_URL: $DATABASE_URL\n      LOG_LEVEL: info\n' > "$MCP_YAML"
agx sync --repo "$WORK/mcprepo" > /dev/null

echo "smoke: a launch writes the MCP config the worktree's commit declares"
git -C "$WORK/mcprepo" add -A
git -C "$WORK/mcprepo" -c user.email=t@agn.test -c user.name=agn commit -q -m "project context"
agx run "say hi" --profile claude-code --repo "$WORK/mcprepo" --json > "$WORK/mcp-run.json"
MCP_TASK="$("$NODE" -e "process.stdout.write(JSON.parse(require('node:fs').readFileSync('$WORK/mcp-run.json', 'utf8')).task.id)")"
MCP_TREE="$("$NODE" -e "process.stdout.write(JSON.parse(require('node:fs').readFileSync('$WORK/mcp-run.json', 'utf8')).task.worktreePath)")"
test -f "$MCP_TREE/.mcp.json"
agx stop "$MCP_TASK" | grep -q "^stopped $MCP_TASK"
agx clean "$MCP_TASK" | grep -q "^cleaned $MCP_TASK"

echo "smoke: agn workflow writes, lists and shows a repo's roles"
mkdir -p "$WORK/wfrepo"
git -C "$WORK/wfrepo" init -q
git -C "$WORK/wfrepo" -c user.email=t@agn.test -c user.name=agn commit -q --allow-empty -m first
agx add "$WORK/wfrepo" > /dev/null
agx init --repo "$WORK/wfrepo" > /dev/null
agx workflow init --repo "$WORK/wfrepo" > "$WORK/wf.txt"
grep -q "^wrote .ag/workflows/tiered.yaml$" "$WORK/wf.txt"
grep -q "^roles: architect (research) > developer (implement) > test-writer (implement) > reviewer (review)$" "$WORK/wf.txt"
agx workflow list --repo "$WORK/wfrepo" | grep -q "^tiered "
agx workflow show tiered --repo "$WORK/wfrepo" | grep -q "^4. reviewer  review  agn picks at sync$"
# A second init keeps the file the user may have edited; --force is how you say otherwise.
! agx workflow init --repo "$WORK/wfrepo" 2> "$WORK/wf-err.txt"
grep -q "exists" "$WORK/wf-err.txt"
# A workflow file that does not parse names the file and the key, and stops the whole list.
printf 'name: broken\nroles:\n  - name: x\n    class: nope\n' > "$WORK/wfrepo/.ag/workflows/broken.yaml"
! agx workflow list --repo "$WORK/wfrepo" 2> "$WORK/wf-err.txt"
grep -q "roles.0.class" "$WORK/wf-err.txt"
grep -q "broken.yaml" "$WORK/wf-err.txt"
rm "$WORK/wfrepo/.ag/workflows/broken.yaml"
agx workflow init --template none --repo "$WORK/wfrepo" | grep -q "^nothing written"

echo "smoke: agn sync compiles the workflow into Claude Code's agents and commands"
agx sync --repo "$WORK/wfrepo" > "$WORK/sync.txt"
# Two instruction files, one agent per role, one command.
test "$(grep -c "^wrote " "$WORK/sync.txt")" -eq 7
# Which model the recommender picks for a class depends on the catalog, so the smoke reads the
# pick off the role line and holds the generated files to it.
grep -Eq "^tiered/architect: claude-code:[^ ]+ \(recommended for research\)$" "$WORK/sync.txt"
ARCHITECT="$(sed -n 's/^tiered\/architect: \([^ ]*\) .*/\1/p' "$WORK/sync.txt")"
head -n 1 "$WORK/wfrepo/.claude/agents/architect.md" | grep -qx -- '---'
grep -qx "model: $(printf '%s' "$ARCHITECT" | cut -d: -f2)" \
  "$WORK/wfrepo/.claude/agents/architect.md"
sed -n 6p "$WORK/wfrepo/.claude/agents/architect.md" |
  grep -q "generated by agn sync from .ag/workflows/tiered.yaml"
grep -q "^1. architect ($ARCHITECT): use the architect subagent.$" \
  "$WORK/wfrepo/.claude/commands/tiered.md"
agx sync --repo "$WORK/wfrepo" > "$WORK/sync2.txt"
test "$(grep -c "^unchanged " "$WORK/sync2.txt")" -eq 7

# A pin this machine can run is used as written, and a profile with no model segment tells the
# subagent to stay on the session's model.
cat > "$WORK/wfrepo/.ag/workflows/pinned.yaml" <<'YAML'
name: pinned
roles:
  - name: fixer
    class: implement
    profile: claude-code:default:native
    instructions: |
      Fix the one thing the task names.
YAML
agx sync --repo "$WORK/wfrepo" > "$WORK/sync-pinned.txt"
grep -q "^pinned/fixer: claude-code:default:native (pinned)$" "$WORK/sync-pinned.txt"
test "$(grep -c "^wrote " "$WORK/sync-pinned.txt")" -eq 2
grep -qx "model: inherit" "$WORK/wfrepo/.claude/agents/fixer.md"
grep -q "^1. fixer (claude-code:default:native): use the fixer subagent.$" \
  "$WORK/wfrepo/.claude/commands/pinned.md"
# Every role here is on Claude Code, so each names the agent file it compiled to and none is skipped.
agx sync --repo "$WORK/wfrepo" --json > "$WORK/sync-pinned.json"
"$NODE" -e '
  const { roles } = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
  const fixer = roles.find((r) => r.workflow === "pinned" && r.role === "fixer");
  if (!roles.every((r) => r.agentFile !== null && r.skipped === null)) process.exit(1);
  if (fixer?.agentFile !== ".claude/agents/fixer.md") process.exit(1);
' "$WORK/sync-pinned.json"

# A pin no profile on this machine answers to is reported and replaced, and the replacement is on
# Claude Code, so the reviewer stays a subagent rather than a handoff.
TIERED_YAML="$WORK/wfrepo/.ag/workflows/tiered.yaml"
sed 's/^    # profile: codex:default:native$/    profile: codex:gpt-5:native/' "$TIERED_YAML" \
  > "$WORK/tiered.yaml"
mv "$WORK/tiered.yaml" "$TIERED_YAML"
agx sync --repo "$WORK/wfrepo" > "$WORK/sync3.txt"
grep -Eq "^tiered/reviewer: claude-code:[^ ]+ \(pin codex:gpt-5:native replaced: .* recommended for review\)$" \
  "$WORK/sync3.txt"
! grep -q "agn handoff" "$WORK/wfrepo/.claude/commands/tiered.md"

# ADR 017's conflict rule covers the new targets too.
printf 'mine\n' > "$WORK/wfrepo/.claude/agents/developer.md"
! agx sync --repo "$WORK/wfrepo" 2> "$WORK/sync-err.txt"
grep -q "developer.md" "$WORK/sync-err.txt"
agx sync --force --repo "$WORK/wfrepo" |
  grep -q "^updated .claude/agents/developer.md (overwritten with --force)$"

echo "smoke: a launch compiles the workflow files the worktree's commit carries"
git -C "$WORK/wfrepo" add -A
git -C "$WORK/wfrepo" -c user.email=t@agn.test -c user.name=agn commit -q -m "project context"
agx run "say hi" --profile claude-code --repo "$WORK/wfrepo" --json > "$WORK/wf-run.json"
WF_TASK="$("$NODE" -e "process.stdout.write(JSON.parse(require('node:fs').readFileSync('$WORK/wf-run.json', 'utf8')).task.id)")"
WF_TREE="$("$NODE" -e "process.stdout.write(JSON.parse(require('node:fs').readFileSync('$WORK/wf-run.json', 'utf8')).task.worktreePath)")"
test -f "$WF_TREE/.claude/commands/tiered.md"
test -f "$WF_TREE/.claude/agents/architect.md"
agx stop "$WF_TASK" | grep -q "^stopped $WF_TASK"
agx clean "$WF_TASK" | grep -q "^cleaned $WF_TASK"

echo "smoke: agn mcp answers the MCP handshake and a tool call on stdout"
INIT='{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"smoke","version":"1"}}}'
{
  printf '%s\n' "$INIT"
  printf '%s\n' '{"jsonrpc":"2.0","method":"notifications/initialized"}'
  printf '%s\n' '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'
  printf '%s\n' '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"agn_status","arguments":{}}}'
} | agx mcp > "$WORK/mcp.jsonl"
# Three requests, three answers: the notification is not one of them.
test "$(grep -c '' "$WORK/mcp.jsonl")" -eq 3
grep -q '"protocolVersion":"2025-06-18"' "$WORK/mcp.jsonl"
grep -q '"name":"agn_run"' "$WORK/mcp.jsonl"
grep -q 'runrepo' "$WORK/mcp.jsonl"
# The token goes from ~/.agnostic/auth-token to the daemon and never onto the agent's side of the pipe.
! grep -q "$(cat "$AGNOSTIC_HOME/auth-token")" "$WORK/mcp.jsonl"

echo "smoke: agn mcp hands a daemon refusal to the agent as an isError result"
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"agn_stop","arguments":{"task":"nope"}}}' |
  agx mcp > "$WORK/mcp-error.jsonl"
grep -q '"isError":true' "$WORK/mcp-error.jsonl"
grep -q 'task-not-found' "$WORK/mcp-error.jsonl"

echo "smoke: agn spec, from no eligible agent to an approved spec in the note"
SPEC_PORT="$("$NODE" -e "process.stdout.write(String(require('$AGNOSTIC_HOME/daemon.json').port))")"
SPEC_TOKEN="$(cat "$AGNOSTIC_HOME/auth-token")"
RUNREPO_ID="$(agx repos --json | "$NODE" -e "
const { repos } = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
const repo = repos.find((row) => row.path.endsWith('/runrepo'));
if (!repo) { throw new Error('runrepo is not registered'); }
process.stdout.write(repo.id);
")"
post() {
  curl -sS -o "$2" -w '%{http_code}' -X POST -H "Authorization: Bearer $SPEC_TOKEN" \
    -H 'content-type: application/json' -d "$3" "http://127.0.0.1:$SPEC_PORT/repos/$RUNREPO_ID/$1"
}
# The smoke's home has no logged-in harness, so no profile is billed to a subscription agn knows.
test "$(post spec "$WORK/spec-409.json" '{"prompt":"add a verbose flag"}')" = "409"
grep -q '"code":"spec-writer-unavailable"' "$WORK/spec-409.json"

write_config 'port: %s\nspec_writer: claude-code:default:native\n' "$FREE_PORT"
test "$(post spec "$WORK/spec.json" '{"prompt":"add a verbose flag"}')" = "200"
grep -q '"title":"Add a verbose flag"' "$WORK/spec.json"
grep -q '"profileId":"claude-code:default:native"' "$WORK/spec.json"
grep -q "^Task: add a verbose flag$" "$WORK/spec-prompt.txt"
grep -q "^## Acceptance$" "$WORK/spec-prompt.txt"
write_config 'port: %s\n' "$FREE_PORT"

# The approved text reaches the note; the prompt stays the one-liner.
test "$(post tasks "$WORK/spec-task.json" '{"prompt":"add a verbose flag","profile":"claude-code","spec":"Add --verbose to the CLI.","acceptance":"- [ ] the flag prints a line per step"}')" = "201"
SPEC_TASK="$("$NODE" -e "process.stdout.write(JSON.parse(require('node:fs').readFileSync('$WORK/spec-task.json', 'utf8')).task.id)")"
grep -q "^## Acceptance$" "$WORK/runrepo/.ag/tasks/$SPEC_TASK.md"
grep -q "^- \[ \] the flag prints a line per step$" "$WORK/runrepo/.ag/tasks/$SPEC_TASK.md"
agx stop "$SPEC_TASK" | grep -q "^stopped $SPEC_TASK"
agx clean "$SPEC_TASK" | grep -q "^cleaned $SPEC_TASK"

echo "smoke: agn memory init is idempotent and adds only what is missing"
# Every path under a folder with its mtime, sorted: the same output means nothing was touched.
snap() { node -e "const fs=require('fs'),p=require('path');const w=d=>fs.readdirSync(d).sort().flatMap(n=>{const f=p.join(d,n),s=fs.statSync(f);return [f+' '+s.mtimeMs,...(s.isDirectory()?w(f):[])]});console.log(w(process.argv[1]).join('\\n'))" "$1"; }
# Always an explicit path under $WORK: the default is a folder in the home, and no step makes one.
agx memory init "$WORK/memory" > "$WORK/memory-init.txt"
test "$(grep -c '^created ' "$WORK/memory-init.txt")" -eq 5
for sub in inbox bots skills; do test -d "$WORK/memory/$sub"; done
test -f "$WORK/memory/README.md"
agx memory path | grep -qxF "$WORK/memory"
grep -qF "$WORK/memory" "$AGNOSTIC_HOME/config.yaml"
BEFORE="$(snap "$WORK/memory")"
agx memory init "$WORK/memory" | grep -q '^kept '
test "$BEFORE" = "$(snap "$WORK/memory")"
# A folder the user already has gains the two missing subfolders, and nothing of theirs changes.
mkdir -p "$WORK/vault/inbox"
printf 'mine\n' > "$WORK/vault/notes.md"
printf 'keep\n' > "$WORK/vault/README.md"
test "$(agx memory init "$WORK/vault" | grep -c '^created ')" -eq 2
test "$(ls "$WORK/vault" | wc -l)" -eq 5
test "$(cat "$WORK/vault/README.md")" = keep
test "$(cat "$WORK/vault/notes.md")" = mine
agx memory init "$WORK/memory" | grep -qF "(was $WORK/vault)"
# The memory check reads the folder just set; the other checks depend on this machine.
if agx doctor --remote > "$WORK/remote-memory.txt"; then echo "smoke: doctor --remote exited 0 with no service installed" >&2; exit 1; fi
grep -qxF "ok    memory: $WORK/memory" "$WORK/remote-memory.txt"
# The repo's notes are keyed on the name the daemon registered, the folder's basename.
mkdir -p "$WORK/memory/projects"
printf 'Smoke memory: runrepo notes.\n' > "$WORK/memory/projects/runrepo.md"

echo "smoke: agn bot add, list and show against the memory folder"
printf -- '---\nprofile: claude-code\n---\nSay hello.\n' > "$WORK/daily.md"
# No TTY here, so no editor starts and `created` is the first line.
agx bot add daily --from "$WORK/daily.md" | grep -q '^created '
test -f "$WORK/memory/bots/daily.md"
agx bot list | grep -q '^daily '
agx bot show daily | grep -q '^profile: *claude-code'
task_id() { "$NODE" -e "process.stdout.write(JSON.parse(require('node:fs').readFileSync(0, 'utf8')).task.id)"; }
schedule_id() { "$NODE" -e "process.stdout.write(JSON.parse(require('node:fs').readFileSync(0, 'utf8')).schedule.id)"; }
# Waits up to ten seconds for a task to reach a status.
wait_status() {
  for _ in $(seq 1 40); do
    agx status "$1" --json | grep -q "\"status\": \"$2\"" && return 0
    sleep 0.25
  done
  echo "smoke: $1 never reached $2" >&2
  exit 1
}

echo "smoke: agn bot run, unattended in its own run folder, saves the final message"
BOT="$(agx bot run daily "smoke prompt" --json | task_id)"
wait_status "$BOT" done
test "$(cat "$AGNOSTIC_HOME/runs/$BOT/result.md")" = "smoke bot result"
grep -q '^## Instructions' "$WORK/bot-prompt.txt"
grep -qF "Say hello." "$WORK/bot-prompt.txt"
grep -q '^## Memory' "$WORK/bot-prompt.txt"
agx status "$BOT" > "$WORK/bot-status.txt"
grep -q '^bot: *daily' "$WORK/bot-status.txt"
grep -q '^origin: *bot' "$WORK/bot-status.txt"
grep -q '^result: ' "$WORK/bot-status.txt"
agx queue | grep -q "^$BOT .*result ready"
test "$(agx result "$BOT")" = "smoke bot result"
if agx queue | grep -q "^$BOT "; then echo "smoke: a read result is still queued" >&2; exit 1; fi

echo "smoke: a bot run refused a tool ends waiting, and agn resume opens its session"
BLOCKED="$(agx bot run daily "need permission" --json | task_id)"
wait_status "$BLOCKED" waiting
agx queue | grep -q "^$BLOCKED .*needs Bash"
"$NODE" -e "
const record = JSON.parse(require('node:fs').readFileSync(process.argv[1], 'utf8'));
if (JSON.stringify(record.needed) !== '[\"Bash\"]') { throw new Error('needed is ' + JSON.stringify(record.needed)); }
" "$AGNOSTIC_HOME/runs/$BLOCKED/run.json"
# A native resume needs a transcript named <session id>.jsonl anywhere under .claude/projects; the
# registry matches on that file name. The folder name only mirrors Claude Code's layout.
BOT_TRANSCRIPTS="$USAGE_HOME/.claude/projects/$(printf '%s' "$AGNOSTIC_HOME/runs/$BLOCKED" | tr '/.' '--')"
mkdir -p "$BOT_TRANSCRIPTS"
# No tokens, so the usage step below still counts only its own session.
printf '{"type":"assistant","sessionId":"fake-bot-1","timestamp":"%s","cwd":"%s","requestId":"req_b","message":{"id":"msg_b","model":"claude-fable-5-1","usage":{"input_tokens":0,"output_tokens":0,"cache_read_input_tokens":0,"cache_creation_input_tokens":0}}}\n' \
  "$("$NODE" -e "process.stdout.write(new Date().toISOString())")" "$AGNOSTIC_HOME/runs/$BLOCKED" > "$BOT_TRANSCRIPTS/fake-bot-1.jsonl"
agx resume "$BLOCKED" --json | grep -q '"via": *"native"'
agx stop "$BLOCKED" | grep -q "^stopped $BLOCKED"
if agx queue | grep -q "^$BLOCKED "; then echo "smoke: a stopped run is still queued" >&2; exit 1; fi

echo "smoke: agn bot run --repo runs in a worktree, and a repo agn does not know is refused"
REPO_BOT="$(agx bot run daily --repo runrepo "smoke repo run" --json | task_id)"
wait_status "$REPO_BOT" done
agx queue done "$REPO_BOT" | grep -q "^done $REPO_BOT"
agx queue | grep -q '^nothing needs you'
agx status "$REPO_BOT" | awk '$1 == "worktree:" { print $2 }' | grep -q "^$AGNOSTIC_HOME/worktrees/"
if agx bot run daily --json --repo nope > "$WORK/bot-nope.txt" 2>&1; then echo "smoke: bot run accepted a repo agn does not know" >&2; exit 1; fi
grep -q '"code":"repo-not-resolved"' "$WORK/bot-nope.txt"

# The timer is not smoked: every is 1m at the least. run-now starts the run through the same path.
echo "smoke: agn schedule add, list, run-now, pause and resume, and the doctor line"
SCHED="$(agx schedule add daily --every 1h --json | schedule_id)"
agx schedule list | grep -q "^$SCHED "
agx schedule list | grep -q 'every 1h'
SRUN="$(agx schedule run-now "$SCHED" --json | task_id)"
wait_status "$SRUN" done
test "$(cat "$AGNOSTIC_HOME/runs/$SRUN/result.md")" = "smoke bot result"
agx doctor | grep -q "^schedule: $SCHED daily every 1h next "
agx schedule pause "$SCHED" | grep -q '^paused '
agx schedule list | grep -q ' paused$'
agx schedule resume "$SCHED" | grep -q '^resumed '

agx bot remove daily | grep -q '^removed '
test ! -e "$WORK/memory/bots/daily.md"
echo "smoke: a schedule whose bot is removed stays and says so, until agn schedule remove"
agx schedule list | grep -q 'problem: '
agx doctor | grep -q "^schedule: $SCHED .*problem: "
agx schedule remove "$SCHED" | grep -q '^removed '
agx schedule list | grep -q '^no schedules'

echo "smoke: agn bot add --template writes a starter bot that runs as written"
agx bot add brief --template daily-brief | grep -q '^created '
agx bot show brief | grep -q '^maxRunning: *1'
agx bot show brief | grep -qF "Write the user's daily brief."
if agx bot run brief --json > "$WORK/bot-refused.txt" 2>&1; then echo "smoke: recommended ran with no subscription-billed agent" >&2; exit 1; fi
grep -q 'headless-run-unsupported' "$WORK/bot-refused.txt"
grep -qF 'claude-code' "$WORK/bot-refused.txt"
# No subscription-billed agent in the smoke home: the refusal names the profile to set, and the user sets it.
"$NODE" -e "
const fs = require('node:fs');
const file = process.argv[1];
fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^profile: recommended /m, 'profile: claude-code '));
" "$WORK/memory/bots/brief.md"
grep -q '^profile: claude-code ' "$WORK/memory/bots/brief.md"
BRIEF="$(agx bot run brief --json | task_id)"
wait_status "$BRIEF" done
grep -qF "Write the user's daily brief." "$WORK/bot-prompt.txt"
if agx bot add nope --template nope > "$WORK/bot-template.txt" 2>&1; then echo "smoke: an unknown template was accepted" >&2; exit 1; fi
grep -q 'coding-lead, daily-brief, inbox-sorter' "$WORK/bot-template.txt"
test ! -e "$WORK/memory/bots/nope.md"
if agx bot add nope --template daily-brief --from "$WORK/daily.md" > /dev/null 2>&1; then echo "smoke: --template and --from were accepted together" >&2; exit 1; fi
agx task delete "$BRIEF" | grep -q "^deleted $BRIEF"
agx bot remove brief | grep -q '^removed '
# Every memory step named a folder under $WORK; none made the default one in the home.
test ! -d "$USAGE_HOME/agnostic-memory"

agx run "smoke task" --profile claude-code --repo "$WORK/runrepo" > "$WORK/run.txt"
grep -q "^started " "$WORK/run.txt"
TASK="$(awk 'NR == 1 { print $2 }' "$WORK/run.txt")"
agx status | grep -q "running"
# A repo with a live task is not closable: the task would be hidden while it runs. Removing it is
# refused for the same reason, before anything is deleted.
if agx repo close "$RUNREPO_ID" > "$WORK/close-busy.txt" 2>&1; then echo "smoke: repo close accepted a repo with a running task" >&2; exit 1; fi
grep -q "agn stop" "$WORK/close-busy.txt"
if agx repo remove "$RUNREPO_ID" > "$WORK/remove-busy.txt" 2>&1; then echo "smoke: repo remove accepted a repo with a running task" >&2; exit 1; fi
grep -q "agn stop" "$WORK/remove-busy.txt"
agx status "$TASK" | grep -q "^tmux: *agn-$TASK"

echo "smoke: the launch prompt names the memory folder and carries the repo's notes"
for _ in 1 2 3 4 5; do
  grep -q "Smoke memory: runrepo notes." "$WORK/agent.log" && break
  sleep 1
done
grep -q "Smoke memory: runrepo notes." "$WORK/agent.log"
grep -q '^## Memory' "$WORK/agent.log"
grep -qF "under \`$WORK/memory/inbox\`" "$WORK/agent.log"

echo "smoke: the terminal socket against the running pane"
PORT="$(node -e "process.stdout.write(String(require('$AGNOSTIC_HOME/daemon.json').port))")"
TOKEN="$(cat "$AGNOSTIC_HOME/auth-token")"
# The client reads the pane width from the same tmux the daemon launched into, so it needs the
# smoke's PATH; TMUX_TMPDIR is already exported for it.
PATH="$SMOKE_PATH" "$NODE" tests/fixtures/bin/terminal-roundtrip.mjs \
  "ws://127.0.0.1:$PORT/tasks/$TASK/terminal" "$TOKEN" "$WORK/agent.log"
# agn's server took agn's config, not the broken one in the home the daemon was started with.
HOME="$USAGE_HOME" PATH="$SMOKE_PATH" tmux -L agn show-options -g status | grep -q "^status off$"
# The wheel scrolls a full-screen agent only when the server took `mouse on` from that config.
PATH="$SMOKE_PATH" tmux -L agn show-options -g mouse | grep -q "^mouse on$"
# The socket closing ends that tmux client and nothing else: the task is still running.
test -z "$(PATH="$SMOKE_PATH" tmux -L agn list-clients -t "agn-$TASK")"
agx status "$TASK" | grep -q "running"
# A page on another origin is refused before its token is looked at, on a route and on an upgrade.
test "$(curl -s -o /dev/null -w '%{http_code}' -H "Origin: http://evil.example" \
  -H "Authorization: Bearer $TOKEN" "http://127.0.0.1:$PORT/repos")" = "403"
curl -s -i -o "$WORK/upgrade.txt" -H "Connection: Upgrade" -H "Upgrade: websocket" \
  -H "Sec-WebSocket-Version: 13" -H "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==" \
  "http://127.0.0.1:$PORT/tasks/$TASK/terminal" || true
head -n 1 "$WORK/upgrade.txt" | grep -q "^HTTP/1.1 401"
grep -q '"code":"unauthorized"' "$WORK/upgrade.txt"

echo "smoke: the hook chain, from the installed config to a waiting task"
agx doctor | grep -q "^tools: gh"
agx hooks install --repo "$WORK/runrepo" | grep -q "^installed claude-code hooks"
test -f "$WORK/runrepo/.claude/settings.local.json"
if grep -q "$(cat "$AGNOSTIC_HOME/auth-token")" "$WORK/runrepo/.claude/settings.local.json"; then echo "smoke: token written into settings.local.json" >&2; exit 1; fi
# The same file carries agn's statusLine command in the running task's worktree: that is where
# Claude Code reports what is left of the plan's rate limit. It carries no token either.
RUN_TREE="$(agx status "$TASK" | awk '$1 == "worktree:" { print $2 }')"
grep -q statusline.sh "$RUN_TREE/.claude/settings.local.json"
if grep -q "$(cat "$AGNOSTIC_HOME/auth-token")" "$RUN_TREE/.claude/settings.local.json"; then echo "smoke: token written into the worktree's settings.local.json" >&2; exit 1; fi
# The task start wrote that file from the worktree, so the main repo's exclude file names it once;
# an uninstall takes the line out and a reinstall puts it and the worktree's hooks back.
grep -qx '.claude/settings.local.json' "$WORK/runrepo/.git/info/exclude"
test "$(grep -cx '.claude/settings.local.json' "$WORK/runrepo/.git/info/exclude")" -eq 1
agx hooks uninstall --repo "$WORK/runrepo" --harness claude-code > /dev/null
test "$(grep -cx '.claude/settings.local.json' "$WORK/runrepo/.git/info/exclude" || true)" -eq 0
agx hooks install --repo "$WORK/runrepo" --harness claude-code > /dev/null
grep -qx '.claude/settings.local.json' "$WORK/runrepo/.git/info/exclude"
# The same command goes in the user's own settings file, where every Claude Code session reads it,
# wrapping the status line already there so it keeps drawing.
USER_SETTINGS="$USAGE_HOME/.claude/settings.json"
SIDECAR="$AGNOSTIC_HOME/hooks/claude-statusline-original.json"
mkdir -p "$USAGE_HOME/.claude"
printf '{"statusLine":{"type":"command","command":"printf mine","padding":0}}' > "$USER_SETTINGS"
agx hooks install --repo "$WORK/runrepo" --harness claude-code > "$WORK/claude-hooks.txt"
grep -q statusline.sh "$USER_SETTINGS"
grep -q "'printf mine'" "$USER_SETTINGS"
grep -q '"padding": 0' "$USER_SETTINGS"
test -f "$SIDECAR"
grep -q "status-line capture: all sessions" "$WORK/claude-hooks.txt"
agx doctor | grep -q "status-line capture: all sessions"
if grep -q "$(cat "$AGNOSTIC_HOME/auth-token")" "$USER_SETTINGS"; then echo "smoke: token written into settings.json" >&2; exit 1; fi
# The repo entry chains the user's own command, not agn's wrapper: one script path, one argument.
grep -q "'printf mine'" "$WORK/runrepo/.claude/settings.local.json"
test "$(grep -c statusline.sh "$WORK/runrepo/.claude/settings.local.json")" = 1
# The opt-out puts their own entry back and leaves nothing of agn's behind.
write_config 'port: %s\nhooks:\n  claude_statusline: repo\n' "$FREE_PORT"
agx hooks install --repo "$WORK/runrepo" --harness claude-code > "$WORK/claude-optout.txt"
grep -q "status-line capture: agn tasks only" "$WORK/claude-optout.txt"
test "$("$NODE" -e "process.stdout.write(require('$USER_SETTINGS').statusLine.command)")" = "printf mine"
test ! -f "$SIDECAR"
write_config 'port: %s\n' "$FREE_PORT"

# Every harness but Claude Code keeps its hooks per user: one file under HOME, never in the repo.
agx hooks install --repo "$WORK/runrepo" --harness gemini > "$WORK/gemini-hooks.txt" 2>&1
grep -q "^installed gemini hooks: $USAGE_HOME/.gemini/settings.json" "$WORK/gemini-hooks.txt"
grep -q "verify: Gemini has no permission hook" "$WORK/gemini-hooks.txt"
test -f "$USAGE_HOME/.gemini/settings.json"
# Grok and Copilot merge every file in a hooks directory, so agn owns one file in each.
GROK_HOOKS="$USAGE_HOME/.grok/hooks/agn.json"
COPILOT_HOOKS="$USAGE_HOME/.copilot/hooks/agn.json"
agx hooks install --repo "$WORK/runrepo" --harness grok 2>/dev/null |
  grep -q "^installed grok hooks: $GROK_HOOKS$"
agx hooks install --repo "$WORK/runrepo" --harness copilot 2>/dev/null > "$WORK/copilot-hooks.txt"
grep -q "^installed copilot hooks: $COPILOT_HOOKS$" "$WORK/copilot-hooks.txt"
grep -q "^  verify: if Copilot ignores the hook" "$WORK/copilot-hooks.txt"
grep -q '"version": 1' "$COPILOT_HOOKS"
# Pi and OpenCode read no hook config: agn writes one whole file each of them loads at start, and
# it carries agn's marker on line 1 so a file of that name the user wrote is never replaced.
PI_EXTENSION="$USAGE_HOME/.pi/agent/extensions/agn-status.ts"
OPENCODE_PLUGIN="$USAGE_HOME/.config/opencode/plugins/agn-status.js"
agx hooks install --repo "$WORK/runrepo" --harness pi 2>/dev/null \
  | grep -q "^installed pi hooks: $PI_EXTENSION$"
head -n 1 "$PI_EXTENSION" | grep -q "^// agn-managed:"
agx hooks install --repo "$WORK/runrepo" --harness opencode 2>/dev/null \
  | grep -q "^installed opencode hooks: $OPENCODE_PLUGIN$"
head -n 1 "$OPENCODE_PLUGIN" | grep -q "^// agn-managed:"
# No config agn wrote under the user's home carries the token: the script reads it at run time.
if grep -rqF "$(cat "$AGNOSTIC_HOME/auth-token")" "$USAGE_HOME"; then echo "smoke: token written under HOME" >&2; exit 1; fi
# `ask` is the fake agent's "my turn is over": it fires a Stop hook through the installed command.
PATH="$SMOKE_PATH" tmux -L agn send-keys -t "agn-$TASK" ask Enter
WAITED=0
while [ "$WAITED" -lt 40 ]; do
  agx status "$TASK" | grep -q "^status: *waiting" && break
  WAITED=$((WAITED + 1))
  sleep 0.25
done
agx status "$TASK" | grep -q "^status: *waiting"

echo "smoke: agn open against a stub editor on PATH"
WORKTREE="$(agx status "$TASK" | awk '$1 == "worktree:" { print $2 }')"
agx open "$TASK" --editor code | grep -q "^opened $WORKTREE in Visual Studio Code"
grep -qF "$WORKTREE" "$WORK/code.log"
agx open "$TASK" --json | grep -q '"argv"'

agx stop "$TASK" | grep -q "^stopped $TASK"
agx status | grep -q "stopped"
# The SessionStart hook above captured the harness's own session id, and the daemon hands it back
# only when the transcript named after it is there, so the fake harness's is written by hand.
SESSION="$(agx status "$TASK" --json | "$NODE" -e "
const { task } = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
if (!task.session || !task.session.sessionId) { throw new Error('no session id was captured'); }
process.stdout.write(task.session.sessionId);
")"
TRANSCRIPTS="$USAGE_HOME/.claude/projects/-work-resume"
mkdir -p "$TRANSCRIPTS"
touch "$TRANSCRIPTS/$SESSION.jsonl"
# --json keeps the terminal: without it, agn hands this shell to tmux.
agx resume "$TASK" --json > "$WORK/resume.json"
grep -q '"via": "native"' "$WORK/resume.json"
agx status "$TASK" | grep -q "running"

echo "smoke: agn outcomes for a task whose branch was merged"
# What the agent would leave behind: a commit on the task's branch, made while it is still running.
WORKTREE="$(agx status "$TASK" | awk '$1 == "worktree:" { print $2 }')"
BRANCH="$(agx status "$TASK" | awk '$1 == "branch:" { print $2 }')"
printf 'one\ntwo\nthree\n' > "$WORKTREE/agent.txt"
git -C "$WORKTREE" add agent.txt
git -C "$WORKTREE" -c user.email=t@agn.test -c user.name=agn commit -q -m "the agent's work"

# What the workspace's right panel reads, through the CLI and through the API.
agx changes "$TASK" > "$WORK/changes.txt"
grep -q "agent.txt  *A  *+3 -0  *committed" "$WORK/changes.txt"
agx changes "$TASK" --json | grep -q '"state": "committed"'
# A file the agent has written but not added reads as unstaged, under its own group in the panel.
printf 'scratch\n' > "$WORKTREE/scratch.txt"
agx changes "$TASK" | grep -q "scratch.txt  *?  *untracked  *unstaged"
rm "$WORKTREE/scratch.txt"
agx changes "$TASK" --patch agent.txt | grep -q "^+three$"
agx changes "$TASK" --json | grep -q '"ahead": 1'
curl -fsS -H "Authorization: Bearer $TOKEN" "http://127.0.0.1:$PORT/tasks/$TASK/changes" |
  grep -q '"pushed":false'

echo "smoke: agn update asks the live agent to bring its branch up to date"
agx update "$TASK" > "$WORK/update.txt"
grep -q "^sent to the live session" "$WORK/update.txt"
# Nothing has pushed this branch yet, so the agent is asked to rebase.
grep -q "^mode: rebase (never pushed)" "$WORK/update.txt"
grep -q "^base: main" "$WORK/update.txt"
# The agent asked for bracketed paste, as a real composer does, so tmux frames what it typed in:
# the line the agent read starts with the paste marker, not with the prompt itself.
TYPED="^line: .*Fetch \`main\`. Bring \`$BRANCH\` up to date"
for _ in 1 2 3 4 5; do
  grep -q "$TYPED" "$WORK/agent.log" && break
  sleep 1
done
grep -q "$TYPED" "$WORK/agent.log"
grep -q "Do not push" "$WORK/agent.log"

echo "smoke: the launch prompt asked for a commit, and agn commit asks for one again"
# Every launch in a worktree agn made ends with the section, so the running task already read it.
for _ in 1 2 3 4 5; do
  grep -q "Commit your work on \`$BRANCH\`" "$WORK/agent.log" && break
  sleep 1
done
grep -q "Commit your work on \`$BRANCH\`" "$WORK/agent.log"
# A repo that says how it commits is sent its own file, as written, in place of agn's default.
mkdir -p "$WORK/runrepo/.ag/prompts"
printf 'Smoke commit rule: one commit per task.\nDo not push.\n' > "$WORK/runrepo/.ag/prompts/commit.md"
agx commit "$TASK" > "$WORK/commit.txt"
grep -q "^asked .* to commit (live)$" "$WORK/commit.txt"
test "$(wc -l < "$WORK/commit.txt")" -eq 1
# tmux frames the paste, so the marker sits between the log's prefix and the first line sent.
for _ in 1 2 3 4 5; do
  grep -q "^line: .*Smoke commit rule: one commit per task\.$" "$WORK/agent.log" && break
  sleep 1
done
grep -q "^line: .*Smoke commit rule: one commit per task\.$" "$WORK/agent.log"
agx commit "$TASK" --json | grep -q '"via": "live"'
rm -r "$WORK/runrepo/.ag/prompts"

echo "smoke: agn pr pushes once to origin and hands back the compare page"
# No clipboard tool on this PATH: agn prints the description instead of taking the author's
# clipboard, which is also the machine-with-no-pbcopy path the command promises.
agx_noclip() {
  HOME="$USAGE_HOME" PATH="$(dirname "$NODE")" "$NODE" --import tsx --conditions development packages/cli/src/main.ts "$@"
}
git init -q --bare "$WORK/origin.git"
git -C "$WORK/runrepo" remote add origin "$WORK/origin.git"
# A local path is not a GitHub remote, and agn refuses before it pushes anything.
! agx_noclip pr "$TASK" --no-open > "$WORK/pr-refused.txt" 2>&1
grep -q "not a GitHub remote" "$WORK/pr-refused.txt"
# A GitHub URL whose pushes git sends to the bare repo beside it: the push is real, GitHub is not.
# `pushInsteadOf`, not `insteadOf`: `git remote get-url origin` expands `insteadOf`, so agn would
# read the local path back and refuse the remote it was just handed.
git -C "$WORK/runrepo" remote set-url origin git@github.com:agn/smoke.git
git -C "$WORK/runrepo" config "url.$WORK/origin.git.pushInsteadOf" git@github.com:agn/smoke.git
agx_noclip pr "$TASK" --no-open > "$WORK/pr.txt"
grep -q "^pushed agn/" "$WORK/pr.txt"
grep -q "^compare: https://github.com/agn/smoke/compare/main\.\.\.agn/" "$WORK/pr.txt"
git -C "$WORK/origin.git" rev-parse --verify "refs/heads/$BRANCH" > /dev/null
grep -q "^--- body ---" "$WORK/pr.txt"
grep -q "^## Spec" "$WORK/pr.txt"
# The second call pushes the same commits again and says so rather than claiming a new push.
agx_noclip pr "$TASK" --no-open | grep -q "already on origin"
# The branch is on origin now, so the same button asks for a merge instead: agn never rewrites a
# branch someone else may have.
agx update "$TASK" | grep -q "^mode: merge (pushed)"
git -C "$WORK/runrepo" config --unset "url.$WORK/origin.git.pushInsteadOf"
git -C "$WORK/runrepo" remote remove origin

agx stop "$TASK" | grep -q "^stopped $TASK"

agx outcomes "$TASK" > "$WORK/outcomes.txt"
grep -q "^tests:" "$WORK/outcomes.txt"
grep -q "^agent lines: *3$" "$WORK/outcomes.txt"
grep -q "^verdict: *not merged$" "$WORK/outcomes.txt"
git -C "$WORK/runrepo" merge --no-ff -q -m "merge the task" "$BRANCH"
agx outcomes "$TASK" | grep -q "^verdict: *accepted"
agx outcomes "$TASK" --json | grep -q '"accepted": true'
# The branch is in main now and the worktree is clean, so the changes read as merged: one line.
agx changes "$TASK" > "$WORK/changes-merged.txt"
grep -q "merged into main" "$WORK/changes-merged.txt"
test "$(wc -l < "$WORK/changes-merged.txt")" -eq 1
agx changes "$TASK" --json | grep -q '"merged": true'
test "$(agx changes "$TASK" --json | grep -c '"path"')" -eq 0

echo "smoke: agn handoff to the next agent"
HANDOFF_NOTE="the parser is done, the printer is not"
agx handoff "$TASK" --to claude-code --note "$HANDOFF_NOTE" > "$WORK/handoff.txt"
grep -q "^handed off $TASK to " "$WORK/handoff.txt"
CHILD="$(awk 'NR == 1 { print $5 }' "$WORK/handoff.txt")"
grep -q "## Handoff to claude-code:default:native at " "$WORK/runrepo/.ag/tasks/$TASK.md"
# The child is launched with the section as part of its first prompt; the fake agent logs it.
for _ in 1 2 3 4 5; do
  grep -q "## Handoff from $TASK" "$WORK/agent.log" && break
  sleep 1
done
grep -q "## Handoff from $TASK" "$WORK/agent.log"
grep -q "$HANDOFF_NOTE" "$WORK/agent.log"
agx status "$CHILD" | grep -q "^parent: *$TASK"
agx stop "$CHILD" | grep -q "^stopped $CHILD"

# A worktree holding work no commit is keeping is kept until the person asking says --force.
touch "$WORKTREE/scratch.txt"
if agx clean "$TASK" 2> "$WORK/clean-error.txt"; then echo "smoke: clean deleted a worktree holding uncommitted work" >&2; exit 1; fi
grep -q "uncommitted" "$WORK/clean-error.txt"
agx clean "$TASK" --force | grep -q "^cleaned $TASK"
# With the worktree gone the changes are read from the main checkout. The branch was merged into
# main further up, so the merge-base is the branch's own tip and the file list is empty by right;
# what this checks is that the read still answers without a worktree.
agx changes "$TASK" --json > "$WORK/changes-cleaned.json"
grep -q '"uncommitted": 0' "$WORK/changes-cleaned.json"
test "$(grep -c '"state": "unstaged"' "$WORK/changes-cleaned.json")" -eq 0

# A resume after a clean rebuilds the worktree at the same path from the branch the clean kept.
agx resume "$TASK" --json > "$WORK/resume-recreated.json"
grep -q '"recreatedFrom": "agn/' "$WORK/resume-recreated.json"
test -d "$WORKTREE"
agx status "$TASK" | grep -q "running"
agx stop "$TASK" | grep -q "^stopped $TASK"

# With the transcript gone the agent no longer has that conversation, so the resume starts fresh
# with the task context instead of launching the agent into its own error.
rm -rf "$TRANSCRIPTS"
agx resume "$TASK" --json > "$WORK/resume-fresh.json"
grep -q '"via": "fresh"' "$WORK/resume-fresh.json"
agx status "$TASK" | grep -q "running"
agx stop "$TASK" | grep -q "^stopped $TASK"

# A stopped task takes the prompt through the resume tree instead: the launch carries it as one
# more section of the task context.
agx update "$TASK" --json > "$WORK/update-fresh.json"
grep -q '"via": "fresh"' "$WORK/update-fresh.json"
for _ in 1 2 3 4 5; do
  grep -q "## Bring up to date" "$WORK/agent.log" && break
  sleep 1
done
grep -q "## Bring up to date" "$WORK/agent.log"
agx stop "$TASK" | grep -q "^stopped $TASK"
# And the line the user reads, which --json replaces with the body: without a terminal to hand
# over, tmux refuses and what agn said before it is all that is left.
agx resume "$TASK" < /dev/null > /dev/null 2> "$WORK/resume-fresh-err.txt" || true
grep -q "history was not recoverable" "$WORK/resume-fresh-err.txt"
agx status "$TASK" | grep -q "running"
agx stop "$TASK" | grep -q "^stopped $TASK"
agx clean "$TASK" --force | grep -q "^cleaned $TASK"
# With the branch gone too there is nothing left to rebuild from, and agn says so.
git -C "$WORK/runrepo" branch -D "$BRANCH" > /dev/null
if agx resume "$TASK" 2> "$WORK/resume-error.txt"; then echo "smoke: resume rebuilt a task whose branch is gone" >&2; exit 1; fi
grep -q "no longer exists" "$WORK/resume-error.txt"

agx clean | grep -q "^cleaned $CHILD"

echo "smoke: agn compare runs one prompt on two agents and keeps the one that is picked"
# The fake `claude` folds `--model opus` into its prompt text, so both siblings launch.
agx compare "compare smoke" --profiles claude-code,claude-code:opus:native --repo "$WORK/runrepo" \
  > "$WORK/compare.txt"
grep -q "^compare " "$WORK/compare.txt"
grep -q "^show: agn compare show " "$WORK/compare.txt"
CID="$(awk 'NR == 1 { print $2 }' "$WORK/compare.txt")"
T1="$(awk 'NR == 2 { print $1 }' "$WORK/compare.txt")"
T2="$(awk 'NR == 3 { print $1 }' "$WORK/compare.txt")"
read -r T2_DIR T2_BRANCH <<EOF
$(agx status "$T2" --json | "$NODE" -e "
const { task } = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
process.stdout.write([task.worktreePath, task.branch].join(' '));
")
EOF
agx status "$T1" | grep -q "^compare: *$CID"
test "$(agx compare show "$CID" | grep -c " running ")" = 2
agx compare pick "$CID" "$T1" | grep -q "^kept $T1"
agx compare show "$CID" | grep -q "^picked: $T1"
agx status "$T2" | grep -q stopped
test ! -d "$T2_DIR"
# The branch the losing agent worked on stays: a pick throws away the worktree, never the commits.
git -C "$WORK/runrepo" rev-parse --verify "refs/heads/$T2_BRANCH" > /dev/null
# The close work writes the outcome row a moment after the pick stopped the loser.
for _ in 1 2 3 4 5 6 7 8 9 10; do
  agx outcomes "$T2" | grep -q "^verdict: *reverted" && break
  sleep 1
done
agx outcomes "$T2" | grep -q "^verdict: *reverted"
# Two profiles at least: one agent is a run, not a compare. --json, because the daemon's refusal
# carries the range in zod's wording and the code is what agn promises.
! agx compare "one agent" --profiles claude-code --repo "$WORK/runrepo" --json \
  2> "$WORK/compare-err.txt"
grep -q '"code":"request-invalid"' "$WORK/compare-err.txt"
# The same name twice is refused in the CLI, before a worktree is made for either agent.
! agx compare "same twice" --profiles claude-code,claude-code --repo "$WORK/runrepo" \
  2> "$WORK/compare-dup.txt"
grep -q "names claude-code twice" "$WORK/compare-dup.txt"
agx stop "$T1" | grep -q "^stopped $T1"
agx clean "$T1" --force | grep -q "^cleaned $T1"

# A folder repo has one working tree, so it has nowhere to run a second agent.
! agx compare "compare smoke" --profiles claude-code,codex --repo "$WORK/runfolder" \
  2> "$WORK/compare-folder.txt"
grep -q "folder repo" "$WORK/compare-folder.txt"

agx run "folder task" --profile claude-code --repo "$WORK/runfolder" > "$WORK/folder.txt"
grep -q "^in place: " "$WORK/folder.txt"
# A folder repo has no git to keep the hook file out of: no exclude file, and no warning for it.
test ! -e "$WORK/runfolder/.git"
if grep -q "hooks install failed" "$AGNOSTIC_HOME/logs/agnd.log"; then echo "smoke: the folder task's hook install failed" >&2; exit 1; fi
FOLDER_TASK="$(awk 'NR == 1 { print $2 }' "$WORK/folder.txt")"
if agx run "second folder task" --profile claude-code --repo "$WORK/runfolder" 2> "$WORK/folder-error.txt"; then echo "smoke: a second task started in a folder repo" >&2; exit 1; fi
grep -q "folder repos run one task at a time" "$WORK/folder-error.txt"
agx stop "$FOLDER_TASK" | grep -q "^stopped"
# A folder task has no branch of agn's, so it has no lines and no verdict to report.
agx outcomes "$FOLDER_TASK" | grep -q "^agent lines: *-$"
agx outcomes "$FOLDER_TASK" | grep -q "^verdict: *-$"

echo "smoke: agn adopt of an agent started outside agn"
# ps reports the script's own name, so this copy of the fake agent has to be called `claude`; the
# wrapper on SMOKE_PATH cannot be, because detection runs it with --version.
ADOPT_BIN="$WORK/adopt-bin"
ADOPT_DIR="$WORK/runrepo/adopted"
mkdir -p "$ADOPT_BIN" "$ADOPT_DIR"
cp tests/fixtures/fake-agent.sh "$ADOPT_BIN/claude"
chmod +x "$ADOPT_BIN/claude"
PATH="$SMOKE_PATH" tmux -L agn new-session -d -s smoke-adopt -c "$ADOPT_DIR" "$ADOPT_BIN/claude"
# The process has to reach the process table before agn can see it.
for _ in 1 2 3 4 5; do
  if agx adopt "$ADOPT_DIR" > "$WORK/adopt.txt" 2> "$WORK/adopt-error.txt"; then
    break
  fi
  sleep 1
done
grep -q "^adopted " "$WORK/adopt.txt"
ADOPTED="$(awk 'NR == 1 { print $2 }' "$WORK/adopt.txt")"
agx status "$ADOPTED" | grep -q "^origin: *adopted"
agx status "$ADOPTED" | grep -q "^tmux: *smoke-adopt"
agx stop "$ADOPTED" | grep -q "^stopped $ADOPTED"

agx daemon stop | grep -q "^agnd stopped"

echo "smoke: agn usage over a transcript the agent left behind"
# A session agn did not start, written where Claude Code writes: it counts against the plan and
# belongs to no task.
NOW="$("$NODE" -e "process.stdout.write(new Date().toISOString())")"
printf '{"type":"assistant","sessionId":"s-smoke","timestamp":"%s","cwd":"%s","requestId":"req_s","message":{"id":"msg_s","model":"claude-fable-5-1","usage":{"input_tokens":1000,"output_tokens":500,"cache_read_input_tokens":200,"cache_creation_input_tokens":0}}}\n' \
  "$NOW" "$WORK/runrepo" > "$USAGE_HOME/.claude/projects/-work-usage/s-smoke.jsonl"

agx usage > "$WORK/usage.txt"
grep -q "^today (" "$WORK/usage.txt"
grep -q "^this week (from " "$WORK/usage.txt"
grep -q "^unknown plan  claude-code " "$WORK/usage.txt"
grep -q "1,700" "$WORK/usage.txt"
agx usage --json > "$WORK/usage.json"
grep -q '"unattributedTokens": 1700' "$WORK/usage.json"

echo "smoke: agn task delete removes the task and keeps its usage and its branch"
agx run "delete me" --profile claude-code --repo "$WORK/runrepo" > "$WORK/delete-run.txt"
DEL_TASK="$(awk 'NR == 1 { print $2 }' "$WORK/delete-run.txt")"
DEL_BRANCH="$(agx status "$DEL_TASK" | awk '$1 == "branch:" { print $2 }')"
# A task with an agent in its worktree keeps every record it has, and the refusal names the stop.
if agx task delete "$DEL_TASK" 2> "$WORK/delete-active.txt"; then echo "smoke: delete accepted a running task" >&2; exit 1; fi
grep -q "agn stop" "$WORK/delete-active.txt"
agx stop "$DEL_TASK" | grep -q "^stopped $DEL_TASK"
agx usage --json > "$WORK/usage-before-delete.json"
agx task delete "$DEL_TASK" | grep -q "^deleted $DEL_TASK: worktree removed, branch agn/"
if agx status "$DEL_TASK" 2> "$WORK/delete-gone.txt"; then echo "smoke: a deleted task still answers" >&2; exit 1; fi
grep -q "no task" "$WORK/delete-gone.txt"
# The branch the task left behind is the user's, so a delete never touches it.
git -C "$WORK/runrepo" branch --list "$DEL_BRANCH" | grep -q "$DEL_BRANCH"
# The parent of $CHILD: the child stays, as a root.
agx task delete "$TASK" | grep -q "^deleted $TASK:"
agx status "$CHILD" | grep -q "^parent: *-$"
# The tokens of both deleted tasks stay in the week's total, with no task to count them against.
agx usage --json > "$WORK/usage-after-delete.json"
"$NODE" -e "
const read = (file) => JSON.parse(require('node:fs').readFileSync(file, 'utf8'));
const week = (body) => body.week.plans.reduce((total, plan) => total + plan.usage.tokens, 0);
const before = week(read('$WORK/usage-before-delete.json'));
const after = week(read('$WORK/usage-after-delete.json'));
if (before !== after) {
  throw new Error('week tokens moved from ' + before + ' to ' + after);
}
"

echo "smoke: the percent of each plan's rate limit, from files on this machine"
# Codex records the plan's own meter on its token_count events; both windows reset ahead of now,
# so both are still worth showing.
RESET_5H="$("$NODE" -e "process.stdout.write(String(Math.floor(Date.now() / 1000) + 3600))")"
RESET_WEEK="$("$NODE" -e "process.stdout.write(String(Math.floor(Date.now() / 1000) + 259200))")"
CODEX_SESSIONS="$USAGE_HOME/.codex/sessions/2026/09/24"
mkdir -p "$CODEX_SESSIONS"
{
  printf '{"timestamp":"%s","type":"session_meta","payload":{"id":"s-limits","cwd":"%s"}}\n' \
    "$NOW" "$WORK/runrepo"
  printf '{"timestamp":"%s","type":"event_msg","payload":{"type":"token_count","info":{"last_token_usage":{"input_tokens":120,"cached_input_tokens":20,"output_tokens":30}},"rate_limits":{"primary":{"used_percent":1,"window_minutes":300,"resets_at":%s},"secondary":{"used_percent":17,"window_minutes":10080,"resets_at":%s}}}}\n' \
    "$NOW" "$RESET_5H" "$RESET_WEEK"
} > "$CODEX_SESSIONS/rollout-2026-09-24T12-00-00-s-limits.jsonl"
agx usage --json | grep -q '"source": "rollout"'
agx usage | grep -q "17% of the week"
# Claude Code reports its figures only to a statusLine command, so agn's script is the capture.
# It writes the payload it was given and hands the same bytes to the command the user had.
PAYLOAD="$("$NODE" -e "
process.stdout.write(JSON.stringify({
  session_id: 's-smoke',
  rate_limits: {
    five_hour: { used_percentage: 58, resets_at: Number(process.argv[1]) },
    seven_day: { used_percentage: 41, resets_at: Number(process.argv[2]) },
  },
}));
" "$RESET_5H" "$RESET_WEEK")"
printf '%s' "$PAYLOAD" | sh "$AGNOSTIC_HOME/hooks/statusline.sh" cat | grep -q rate_limits
test "$(cat "$AGNOSTIC_HOME/rate-limits/claude-code.json")" = "$PAYLOAD"
agx usage | grep -q "58% of the 5-hour window"
agx usage --json | grep -q '"freshness": "current"'
# The file's mtime is when the harness said it, so ageing the file ages the figure. Node's
# utimesSync is the one portable way to set it on both macOS and Linux.
"$NODE" -e "
const { utimesSync } = require('node:fs');
const when = new Date(Date.now() - 3 * 3600 * 1000);
utimesSync(process.argv[1], when, when);
" "$AGNOSTIC_HOME/rate-limits/claude-code.json"
agx usage > "$WORK/usage-aged.txt"
grep -q '~58% of the 5-hour window' "$WORK/usage-aged.txt"
grep -q 'as of 3 h ago' "$WORK/usage-aged.txt"

echo "smoke: a budget in config.yaml, warned about and overridden"
# The smoke's transcripts belong to no task, so nothing is priced and the window reads $0.00.
write_config 'port: %s\nbudget:\n  daily_usd: 0.01\n' "$FREE_PORT"
agx usage > "$WORK/budget-usage.txt"
grep -q '^budget today \$0.00 of \$0.01 (0%, ok)$' "$WORK/budget-usage.txt"
agx usage --json | grep -q '"limitUsd": 0.01'
# The flag parses, and a run agn cannot bill by the token is never refused.
agx run "budget flag" --profile claude-code --repo "$WORK/runrepo" --ignore-budget > "$WORK/budget-run.txt"
grep -q "^started " "$WORK/budget-run.txt"
BUDGET_TASK="$(awk 'NR == 1 { print $2 }' "$WORK/budget-run.txt")"
agx stop "$BUDGET_TASK" | grep -q "^stopped $BUDGET_TASK"
agx clean "$BUDGET_TASK" | grep -q "^cleaned $BUDGET_TASK"
# A key under `budget` that agn does not know is an error, not a silent default.
write_config 'port: %s\nbudget:\n  daily_usd: 0.01\n  bogus: 1\n' "$FREE_PORT"
! agx usage 2> "$WORK/budget-err.txt"
grep -q "bogus\|unrecognized" "$WORK/budget-err.txt"
write_config 'port: %s\n' "$FREE_PORT"

# Pi writes a message-graph transcript of its own, under its own home directory.
mkdir -p "$USAGE_HOME/.pi/agent/sessions"
printf '{"type":"session","id":"s-pi-smoke","timestamp":"%s","cwd":"%s"}\n{"type":"model_change","modelId":"claude-fable-5-1","timestamp":"%s"}\n{"type":"message","id":"m-pi-smoke","timestamp":"%s","message":{"role":"assistant","usage":{"input":300,"output":100,"cost":0.42}}}\n' \
  "$NOW" "$WORK/runrepo" "$NOW" "$NOW" > "$USAGE_HOME/.pi/agent/sessions/s-pi-smoke.jsonl"
agx usage > "$WORK/usage-pi.txt"
grep -q "^unknown plan  pi " "$WORK/usage-pi.txt"
grep -q "400" "$WORK/usage-pi.txt"
# Pi wrote what the turn cost, so agn shows that figure rather than pricing the tokens itself.
grep -q '\$0.42' "$WORK/usage-pi.txt"

echo "smoke: an installed agent that records no usage is named, never hidden"
# A stub on PATH is an agent agn detects; nothing on this machine counts kimi's tokens.
{
  echo '#!/bin/sh'
  echo 'echo "kimi 1.0.0"'
} > "$FAKEBIN/kimi"
chmod +x "$FAKEBIN/kimi"
# doctor re-detects, so the stub is on the machine as far as the daemon is concerned.
agx doctor | grep -q "not available"
agx usage | grep -q "usage not available for kimi: nothing on this machine records it"
agx usage --json | grep -q '"kimi"'
# Every installed agent that records usage keeps a row, whether or not a window counted it.
agx usage --json | "$NODE" -e "
const read = require('node:fs').readFileSync(0, 'utf8');
const { present } = JSON.parse(read);
const named = present.map((row) => row.harness);
if (!named.includes('claude-code')) {
  throw new Error('usage left out an installed agent that records usage');
}
if (named.includes('kimi')) {
  throw new Error('usage called an agent that records nothing present');
}
for (const row of present) {
  for (const key of ['harness', 'vendor', 'plan']) {
    if (!(key in row)) { throw new Error(\`a present row carries no \${key}\`); }
  }
}
"
rm -f "$FAKEBIN/kimi"
agx daemon stop | grep -q "^agnd stopped"
echo "smoke: agn catalog update against a loopback catalog server"
# The published catalog agn would fetch, served from this machine: the smoke never leaves it.
CATALOG_DIR="$WORK/catalog"
mkdir -p "$CATALOG_DIR"
cp tests/fixtures/catalog/remote/catalog.json "$CATALOG_DIR/catalog.json"
# The server binds an ephemeral loopback port and prints it, so the smoke claims no fixed port.
"$NODE" tests/fixtures/bin/catalog-server.mjs "$CATALOG_DIR" > "$WORK/catalog-server.log" &
CATALOG_PID=$!
CATALOG_PORT=""
for _ in 1 2 3 4 5 6 7 8 9 10; do
  CATALOG_PORT="$(awk '{ print $NF }' "$WORK/catalog-server.log")"
  [ -n "$CATALOG_PORT" ] && break
  sleep 0.25
done
test -n "$CATALOG_PORT"
curl -fsS "http://127.0.0.1:$CATALOG_PORT/manifest.json" > /dev/null
export AGNOSTIC_CATALOG_URL="http://127.0.0.1:$CATALOG_PORT"
# Until here the daily check was off, so no daemon has recorded one.
test ! -f "$AGNOSTIC_HOME/catalog-check.json"
printf 'port: %s\n' "$FREE_PORT" > "$AGNOSTIC_HOME/config.yaml"

agx catalog update | grep -q "^catalog updated 1 → 2 (generated 2026-09-08, 4 benchmark rows)$"
test -f "$AGNOSTIC_HOME/catalog.json"
agx catalog update | grep -q "^catalog 2 is current (generated 2026-09-08)$"
grep -q '"outcome": "current"' "$AGNOSTIC_HOME/catalog-check.json"
agx catalog show claude-code:opus:native | head -1 | grep -q "^catalog 2 (downloaded, generated 2026-09-08; checked "
agx catalog show claude-code:opus:native | grep -q "terminal-bench"
agx catalog show claude-code:default:native | grep -q "^no rows for claude-code:default:native$"
agx daemon stop | grep -q "^agnd stopped"

echo "smoke: catalog_check: false keeps the daemon from reaching out at all"
OPTOUT_HOME="$(mktemp -d)"
OPTOUT_PORT="$("$NODE" -e "const s=require('net').createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>process.stdout.write(String(p)))})")"
printf 'port: %s\ncatalog_check: false\n' "$OPTOUT_PORT" > "$OPTOUT_HOME/config.yaml"
AGNOSTIC_HOME="$OPTOUT_HOME" agx daemon start > /dev/null
# The start check would have run five seconds in; nothing may be recorded, now or later.
sleep 7
test ! -f "$OPTOUT_HOME/catalog-check.json"
AGNOSTIC_HOME="$OPTOUT_HOME" agx catalog show claude-code:opus:native | head -1 | grep -q "daily check off)$"
# Opting out of the daily check does not take the command away.
AGNOSTIC_HOME="$OPTOUT_HOME" agx catalog update | grep -q "^catalog updated 1 → 2 "
AGNOSTIC_HOME="$OPTOUT_HOME" agx daemon stop | grep -q "^agnd stopped"
unset AGNOSTIC_CATALOG_URL
kill "$CATALOG_PID" 2> /dev/null || true
# Reaped here so the shell does not announce the kill in the middle of the smoke's output.
wait "$CATALOG_PID" 2> /dev/null || true

echo "smoke: remote MCP clients on POST /mcp and agn remote"
MCP_PORT="$("$NODE" -e "const s=require('net').createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>process.stdout.write(String(p)))})")"
MCP_HOME="$(mktemp -d)"
printf 'port: %s\ncatalog_check: false\n' "$MCP_PORT" > "$MCP_HOME/config.yaml"
agmcp() {
  AGNOSTIC_HOME="$MCP_HOME" HOME="$EARLY_HOME" PATH="$EMPTY" \
    "$NODE" --import tsx --conditions development packages/cli/src/main.ts "$@"
}
agmcp remote status | grep -q "^remote: off (tailscale not installed)"
if agmcp remote enable 2> "$WORK/remote-err.txt"; then echo "smoke: remote enable succeeded without tailscale" >&2; exit 1; fi
grep -q "tailscale" "$WORK/remote-err.txt"
agmcp remote disable | grep -q "^remote: off"
agmcp doctor | grep -q "^remote: off"
CLIENT_JSON="$(agmcp mcp clients add smokeclient --read-only --json)"
CLIENT_TOK="$("$NODE" -e "process.stdout.write(JSON.parse(process.argv[1]).token)" "$CLIENT_JSON")"
test -n "$CLIENT_TOK"
# Main token is refused on /mcp; client token is refused on /tasks and /remote/enable.
test "$(curl -s -o /dev/null -w '%{http_code}' -X POST -H "Authorization: Bearer $(cat "$MCP_HOME/auth-token")" -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"ping"}' "http://127.0.0.1:$MCP_PORT/mcp")" = "401"
test "$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $CLIENT_TOK" "http://127.0.0.1:$MCP_PORT/tasks")" = "401"
test "$(curl -s -o /dev/null -w '%{http_code}' -X POST -H "Authorization: Bearer $CLIENT_TOK" "http://127.0.0.1:$MCP_PORT/remote/enable")" = "401"
curl -fsS -X POST -H "Authorization: Bearer $CLIENT_TOK" -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"smoke","version":"1"}}}' \
  "http://127.0.0.1:$MCP_PORT/mcp" | grep -q '"protocolVersion":"2025-06-18"'
curl -fsS -X POST -H "Authorization: Bearer $CLIENT_TOK" -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"agn_run","arguments":{"prompt":"hi"}}}' \
  "http://127.0.0.1:$MCP_PORT/mcp" | grep -q 'client-tool-denied'
agmcp mcp clients revoke smokeclient | grep -q "^revoked smokeclient;"
test "$(curl -s -o /dev/null -w '%{http_code}' -X POST -H "Authorization: Bearer $CLIENT_TOK" -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":3,"method":"ping"}' "http://127.0.0.1:$MCP_PORT/mcp")" = "401"
if grep -qF "$CLIENT_TOK" "$MCP_HOME/logs/agnd.log"; then echo "smoke: client token leaked to agnd.log" >&2; exit 1; fi
agmcp daemon stop > /dev/null
rm -rf "$MCP_HOME"

echo "smoke: secrets file store and machine-level connections never leak values"
SEC_PORT="$("$NODE" -e "const s=require('net').createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>process.stdout.write(String(p)))})")"
SEC_HOME="$(mktemp -d)"
printf 'port: %s\ncatalog_check: false\nsecrets:\n  store: file\n' "$SEC_PORT" > "$SEC_HOME/config.yaml"
SEC_STORE_VAL="smoke-store-secret-${RANDOM}${RANDOM}"
SEC_ENV_VAL="smoke-env-secret-${RANDOM}${RANDOM}"
agsec() {
  AGNOSTIC_HOME="$SEC_HOME" HOME="$EARLY_HOME" PATH="$(dirname "$NODE")" OPENROUTER_API_KEY="$SEC_ENV_VAL" \
    "$NODE" --import tsx --conditions development packages/cli/src/main.ts "$@"
}
printf '%s' "$SEC_STORE_VAL" | agsec secret set OPENROUTER_API_KEY | grep -q "^set OPENROUTER_API_KEY (file "
agsec secret list | grep -q "^OPENROUTER_API_KEY *set "
test "$(stat -f '%Lp' "$SEC_HOME/secrets/OPENROUTER_API_KEY" 2>/dev/null || stat -c '%a' "$SEC_HOME/secrets/OPENROUTER_API_KEY")" = "600"
agsec doctor --json > "$WORK/sec-doctor.json"
grep -q '"name": "OPENROUTER_API_KEY"' "$WORK/sec-doctor.json"
grep -q '"source": "secret"' "$WORK/sec-doctor.json"
if grep -qF "$SEC_STORE_VAL" "$WORK/sec-doctor.json"; then echo "smoke: secret leaked into doctor JSON" >&2; exit 1; fi
agsec connect add smokeconn --command "$NODE" --arg -e --arg 'process.exit(0)' --env TOKEN='$SMOKE_TOKEN' | grep -q "^added smokeconn "
agsec connect list | grep -q "smokeconn"
if grep -rnF "$SEC_STORE_VAL" "$SEC_HOME" --exclude-dir=secrets; then echo "smoke: secret leaked under AGNOSTIC_HOME" >&2; exit 1; fi
agsec secret remove OPENROUTER_API_KEY | grep -q "^removed OPENROUTER_API_KEY$"
agsec doctor | grep -q 'OPENROUTER_API_KEY .*set (environment)'
agsec daemon stop > /dev/null
rm -rf "$SEC_HOME"

echo "smoke: the workspace is built and served at /ui"
pnpm --filter @agnostic/ui build
agx daemon start > /dev/null
UI_PORT="$("$NODE" -e "process.stdout.write(String(require('$AGNOSTIC_HOME/daemon.json').port))")"
# The summary the workspace reads once a page load to decide whether to call the catalog stale.
curl -fsS -H "Authorization: Bearer $(cat "$AGNOSTIC_HOME/auth-token")" \
  "http://127.0.0.1:$UI_PORT/catalog" | grep -q '"checkEnabled"'
test "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$UI_PORT/catalog")" = 401
# No Authorization header on any of these: the page is served to the browser before it has a token.
curl -fsS -D "$WORK/ui.h" "http://127.0.0.1:$UI_PORT/ui" > "$WORK/ui.html"
grep -qi "^content-type: text/html" "$WORK/ui.h"
grep -q 'id="root"' "$WORK/ui.html"
curl -fsS "http://127.0.0.1:$UI_PORT/ui/" | grep -q 'id="root"'
UI_ASSET="$(ls packages/ui/dist/assets | grep '\.js$' | head -1)"
curl -fsS -o /dev/null "http://127.0.0.1:$UI_PORT/ui/assets/$UI_ASSET"
# The terminal tabs are in the bundle: the socket's path and the subprotocol it authenticates with.
test -n "$(grep -l '/terminal' packages/ui/dist/assets/*.js)"
test -n "$(grep -l 'agn-token\.' packages/ui/dist/assets/*.js)"
# So is the Changes column: the endpoint it reads and a line only its diff renderer prints.
test -n "$(grep -l '/changes' packages/ui/dist/assets/*.js)"
# And the Compare view, which is the one part of the page that reads a compare.
test -n "$(grep -l '/compares/' packages/ui/dist/assets/*.js)"
test -n "$(grep -l 'binary file, no diff' packages/ui/dist/assets/*.js)"
# And the command palette, which is the only place that line is written.
test -n "$(grep -l 'Type a command' packages/ui/dist/assets/*.js)"
# And the plan cell's usage panel, whose API-rate line is written nowhere else.
test "$(grep -l 'at API rates, not billed' packages/ui/dist/assets/*.js | wc -l | tr -d ' ')" = 1
# And the Changes panel's commit ask, which is the only place its label is written.
test -n "$(grep -l 'Ask the agent to commit' packages/ui/dist/assets/*.js)"
# And the New task tab, which is what the centre draws with no task open.
test -n "$(grep -l 'What should an agent work on' packages/ui/dist/assets/*.js)"
# And the Needs you strip, which is the one place a waiting task is named across repos.
test -n "$(grep -l 'Needs you' packages/ui/dist/assets/*.js)"
# And the usage bar's plan question, which is the only place the page asks for a plan.
test -n "$(grep -l 'plan are you on' packages/ui/dist/assets/*.js)"
# The queued glyph's animation is the design's one moving part, and it is in the built stylesheet.
test -n "$(grep -l 'glyph-spin' packages/ui/dist/assets/*.css)"
# The mono is whichever of the stack the machine has: the page asks no host for a font.
! grep -q "fonts.googleapis" packages/ui/dist/index.html
# And nothing of the daemon's own runtime is: the page imports types from core and never its code.
test "$(grep -L execa packages/ui/dist/assets/*.js | wc -l)" = "$(ls packages/ui/dist/assets/*.js | wc -l)"
test "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$UI_PORT/ui/nope.js")" = 404
# The server builds a URL from the request line, which collapses `..` before any route sees it:
# this lands on `/` and the bearer check refuses it. Nothing outside dist is ever read.
test "$(curl -s -o /dev/null -w '%{http_code}' --path-as-is "http://127.0.0.1:$UI_PORT/ui/../")" = 401
agx ui --no-open | grep -q "^http://127.0.0.1:$UI_PORT/ui#token=$(cat "$AGNOSTIC_HOME/auth-token")$"
# The token reaches the browser through the fragment and nothing else: not a request line, not a log.
if grep -q "$(cat "$AGNOSTIC_HOME/auth-token")" "$AGNOSTIC_HOME/logs/agnd.log"; then echo "smoke: token written to agnd.log" >&2; exit 1; fi
grep -q "http GET /ui" "$AGNOSTIC_HOME/logs/agnd.log"
agx daemon stop > /dev/null

echo "smoke: nothing in agn calls out except the catalog check"
# This grep catches a new naked fetch call: the three files it finds all talk to loopback (ADR 002).
# The third is the text of the Pi extension and the OpenCode plugin, which post to the daemon's own
# port from inside the harness. The catalog's own call is made through an injected fetch, so the
# host grep below is what covers it - one file names a host that is not this machine, and that file
# is the catalog's source list.
FETCHERS="$(grep -rlE "(^|[^A-Za-z.])fetch\(" packages/*/src --include='*.ts' | grep -v '\.test\.ts$' | sort | tr '\n' ' ')"
test "$FETCHERS" = "packages/core/src/daemon-probe.ts packages/hooks/src/hook-post-source.ts packages/registry/src/detect-local-servers.ts "
test "$(grep -rl "raw.githubusercontent.com" packages/*/src --include='*.ts' | wc -l | tr -d ' ')" -eq 1
grep -q "raw.githubusercontent.com" packages/catalog/src/catalog-source.ts
# One file writes to a remote, and it pushes without --force. Everything else git is asked to do
# is a read. The guard matches the git argv form (`git push`, or a `"push",` argv element), so a
# user-facing word `push` elsewhere, such as a label, does not trip it.
PUSHERS="$(grep -rl "git push\|\"push\"," packages/*/src --include='*.ts' | grep -v test | tr '\n' ' ')"
test "$PUSHERS" = "packages/daemon/src/push-branch.ts "
if grep -rq -- "--force" packages/daemon/src/push-branch.ts; then echo "smoke: push-branch.ts names --force" >&2; exit 1; fi
# Bring up to date asks the agent to rebase, merge and fetch; agn runs none of them. The only git
# command in the daemon or the executor that names one of those words is the merge-base read.
GIT_WRITES="$(grep -rnE "git.*(rebase|merge|fetch)" packages/daemon/src packages/executor-tmux/src --include='*.ts' | grep -v "\.test\.ts:" | grep -v "merge-base" || true)"
if [ -n "$GIT_WRITES" ]; then echo "smoke: agn runs a git write itself: $GIT_WRITES" >&2; exit 1; fi
