import type { RemoteResponse } from "@agnostic/core";
import { Command } from "commander";
import { type CliContext, writeJson } from "../context.js";

export function remoteCommand(ctx: CliContext): Command {
  return new Command("remote")
    .description("expose /mcp on your tailnet via Tailscale Serve")
    .addCommand(enableCommand(ctx))
    .addCommand(statusCommand(ctx))
    .addCommand(disableCommand(ctx));
}

function enableCommand(ctx: CliContext): Command {
  return new Command("enable")
    .description("forward https://<your-machine>/mcp to this loopback daemon via Tailscale Serve")
    .action(async () => {
      const response = await (await ctx.client()).enableRemote();
      if (ctx.json) {
        writeJson(ctx.io, response);
        return;
      }
      ctx.io.out(`remote: ${response.url} -> 127.0.0.1:${response.port}/mcp (tailnet only)`);
      ctx.io.out("Clients need a client token: agn mcp clients add <name>");
    });
}

function statusCommand(ctx: CliContext): Command {
  return new Command("status")
    .description("show whether /mcp is forwarded through Tailscale Serve")
    .action(async () => {
      const response = await (await ctx.client()).remote();
      if (ctx.json) {
        writeJson(ctx.io, response);
        return;
      }
      ctx.io.out(formatRemoteStatus(response));
    });
}

function disableCommand(ctx: CliContext): Command {
  return new Command("disable")
    .description("remove the Tailscale Serve /mcp forward (other forwards are kept)")
    .action(async () => {
      const before = await (await ctx.client()).remote();
      const response = await (await ctx.client()).disableRemote();
      if (ctx.json) {
        writeJson(ctx.io, response);
        return;
      }
      if (before.forward !== null) {
        ctx.io.out("remote: off; the /mcp forward was removed");
        return;
      }
      ctx.io.out(formatRemoteStatus(response));
    });
}

function formatRemoteStatus(response: RemoteResponse): string {
  if (response.tailscale.state === "missing") {
    return "remote: off (tailscale not installed)";
  }
  if (response.tailscale.state === "signed-out") {
    return "remote: off (tailscale signed out)";
  }
  if (response.forward === null || response.url === null) {
    return "remote: off";
  }
  if (!response.forward.current) {
    const portMatch = /:(\d+)\//.exec(response.forward.target);
    const other = portMatch?.[1] ?? response.forward.target;
    return `remote: ${response.url} -> ${response.forward.target} (forward points at port ${other}; run agn remote enable)`;
  }
  return `remote: ${response.url} -> 127.0.0.1:${response.port}/mcp (tailnet only)`;
}
