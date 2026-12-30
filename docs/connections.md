# Connections and secrets

A **connection** is an MCP server you configure once at machine level (`~/.agnostic/mcp.yaml`). A **secret** is a named environment variable (`agn secret set NAME`) that supplies credentials for connections, `.ag/mcp.yaml` servers, or model providers without putting values in config files, repositories, or shell history.

## Adding connections

Add a remote (Streamable HTTP) server or a local stdio command:

```bash
agn connect add linear \
  --url https://mcp.linear.app/mcp \
  --header Authorization='$LINEAR_API_KEY' \
  --repo api --repo web

agn connect add files \
  --command npx --arg -y --arg @modelcontextprotocol/server-filesystem \
  --env ROOT_TOKEN='$FILES_TOKEN' \
  --all-repos

agn connect list
agn connect remove linear
```

Write credentials as `$NAME` in `--header` or `--env`. Literal tokens that look like secrets, and partial substitutions such as `Bearer $TOKEN`, are refused — put the entire header value in the secret instead (for example `Bearer lin_api_...`).

- **Repo tasks** receive a connection only when its `repos` list includes that repo (or is `all`). By default a new connection has `repos: []` so it is available only to bots that explicitly name it.
- **Bots** declare `connections: [linear]` in their front matter and receive those connections regardless of `repos`.

## Storing secrets

`agn secret set <NAME>` reads a single-line value (up to 8192 bytes) from stdin — piped or typed at a hidden terminal prompt — never from a flag:

```bash
printf 'Bearer lin_api_...' | agn secret set LINEAR_API_KEY
agn secret set OPENROUTER_API_KEY    # prompts with echo off on a terminal
agn secret list
agn secret remove LINEAR_API_KEY
```

Reserved shell, tmux, and agn variable names (`PATH`, `HOME`, `SHELL`, `TMUX*`, `AGN_*`, `AGNOSTIC_*`) are refused.

### Where secrets live

- **macOS (default):** the login Keychain, stored under service `agnostic` and account `<NAME>` via `/usr/bin/security`. Always create items with `agn secret set`: a Keychain item created by hand can prompt for GUI approval, which the daemon cannot answer. Over SSH when the login Keychain is locked, `agn` reports `secret-store-locked` — run `security unlock-keychain` first, or switch to the file store.
- **Linux and containers (default):** `~/.agnostic/secrets/<NAME>` with mode `0600` inside a `0700` directory, written atomically via temp file and rename.
- **Override:** set `secrets: { store: file }` or `secrets: { store: keychain }` in `~/.agnostic/config.yaml`.

When a variable exists in both the secret store and the daemon's environment, the secret store wins. `agn doctor` and `agn secret list` show `set` / `set (secret)` versus `set (environment)`.

## How each agent receives connections and secrets

At task launch, the daemon resolves only the secrets that run needs: provider API keys and `$NAME` references from that run's connections and `.ag/mcp.yaml`. Nothing else from the store enters the session.

| Agent | Per-run connection delivery |
|---|---|
| Claude Code | `--mcp-config ~/.agnostic/sessions/agn-<task>.mcp.json` (mode `0600`, `${NAME}` references only) |
| Codex | `-c mcp_servers.<name>.…` overrides with `env_vars` names only |
| Other harnesses | `not available for <harness>` in `agn doctor`; configure servers in `.ag/mcp.yaml` or the harness directly |

Interactive browser sign-in flows for OAuth-gated MCP servers stay in the harness itself.

## What agn never does with secret values

- Never passes a secret value on any process `argv` (tmux sessions receive secrets through `update-environment` and the client process environment, never `-e KEY=VALUE`).
- Never writes a secret value into a repo worktree, `~/.agnostic/mcp.yaml`, per-run MCP files, service unit files, or `agnd.log`.
- Never returns or echoes a secret value in any HTTP response, CLI error, or UI screen.
