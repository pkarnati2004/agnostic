# Remote access: `/mcp` on your tailnet

`agn remote enable` configures Tailscale Serve to forward `https://<your-machine>/mcp` to the local daemon on `127.0.0.1:<port>/mcp`. The daemon keeps binding loopback only; nothing else (`/tasks`, `/ui`, `/hooks/*`, `/remote`, or the terminal socket) is forwarded.

## Prerequisites

- **Tailscale** installed and signed in (`tailscale status` reports `Running`). On macOS with the App Store build, link the CLI onto `PATH` (`sudo ln -s /Applications/Tailscale.app/Contents/MacOS/Tailscale /usr/local/bin/tailscale`) and re-run `agn daemon install` if you use the login service.
- **MagicDNS and HTTPS certificates** enabled in the Tailscale admin console.
- A **client token** created with `agn mcp clients add <name>` (see [Remote clients](mcp.md#remote-clients)).

## Commands

```bash
agn remote enable     # forwards https://<your-machine>/mcp -> 127.0.0.1:<port>/mcp
agn remote status     # shows the current forward or why remote is off
agn remote disable    # removes the /mcp forward only (other Tailscale Serve handlers stay)
```

`agn remote` never runs `tailscale serve reset`. Any other handler you configured on port 443 stays untouched when you enable or disable `/mcp`.

## Using another HTTPS reverse proxy

You do not have to use Tailscale. Any HTTPS reverse proxy on your tailnet or VPN (such as Caddy or nginx) forwarding `/mcp` alone to `http://127.0.0.1:<port>/mcp` works identically. Keep the daemon bound to `127.0.0.1` and authenticate clients with tokens issued by `agn mcp clients add`.

## What leaves your machine

Nothing new from agn: `agn remote` invokes the local `tailscale` CLI and opens no outbound network connection of its own. Inbound requests on `/mcp` must present a valid `agnc_*` client bearer token; the daemon's main token is refused on `/mcp`, and client tokens are refused on every other route.
