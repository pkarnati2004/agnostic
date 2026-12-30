import {
  ProcessError,
  type RemoteReport,
  type RemoteResponse,
  type run as runProcess,
} from "@agnostic/core";
import { DaemonError } from "./error.js";

const TAILSCALE_TIMEOUT_MS = 15_000;
const MCP_PATH = "/mcp";
const HTTPS_PORT = "443";
const SYMLINK_HINT =
  "Install Tailscale or link its CLI onto PATH (macOS App Store: sudo ln -s /Applications/Tailscale.app/Contents/MacOS/Tailscale /usr/local/bin/tailscale), then reinstall the service if used.";

export type TailscaleState =
  | { state: "missing" }
  | { state: "signed-out"; backendState: string; version: string | null }
  | { state: "ready"; dnsName: string; https: boolean; version: string | null };

/** Reads Tailscale CLI version and login/HTTPS status; never mutates Tailscale state. */
export async function tailscaleState(
  env: Record<string, string>,
  runFn: typeof runProcess,
): Promise<TailscaleState> {
  const version = await readVersion(env, runFn);
  if (version === "missing") {
    return { state: "missing" };
  }
  const status = await runTailscale(env, runFn, ["status", "--json"]);
  if (status === "missing") {
    return { state: "missing" };
  }
  const parsed = parseJson(status) as {
    BackendState?: unknown;
    CertDomains?: unknown;
    Self?: { DNSName?: unknown };
  } | null;
  const backendState = typeof parsed?.BackendState === "string" ? parsed.BackendState : "Unknown";
  if (backendState !== "Running") {
    return { state: "signed-out", backendState, version };
  }
  const rawDns = typeof parsed?.Self?.DNSName === "string" ? parsed.Self.DNSName : "";
  const dnsName = rawDns.replace(/\.$/, "");
  const certDomains = Array.isArray(parsed?.CertDomains)
    ? parsed.CertDomains.filter((d): d is string => typeof d === "string" && d.length > 0)
    : [];
  return { state: "ready", dnsName, https: certDomains.length > 0, version };
}

/** Reads `tailscale serve status --json` and returns the `/mcp` proxy target if configured. */
export async function readMcpForward(
  env: Record<string, string>,
  runFn: typeof runProcess,
): Promise<{ target: string } | null> {
  const stdout = await runTailscale(env, runFn, ["serve", "status", "--json"]).catch(() => null);
  if (stdout === null || stdout === "missing" || stdout.trim() === "") {
    return null;
  }
  const parsed = parseJson(stdout) as {
    Web?: Record<string, { Handlers?: Record<string, { Proxy?: unknown }> }>;
  } | null;
  const web = parsed?.Web;
  if (web === undefined || web === null || typeof web !== "object") {
    return null;
  }
  for (const host of Object.values(web)) {
    const proxy = host?.Handlers?.[MCP_PATH]?.Proxy;
    if (typeof proxy === "string" && proxy.length > 0) {
      return { target: proxy };
    }
  }
  return null;
}

/** Adds or updates ONLY the `/mcp` path handler on HTTPS 443; never runs `serve reset`. */
export async function addMcpForward(
  port: number,
  env: Record<string, string>,
  runFn: typeof runProcess,
): Promise<void> {
  const target = expectedTarget(port);
  await runServe(env, runFn, [
    "serve",
    "--bg",
    "--yes",
    `--https=${HTTPS_PORT}`,
    "--set-path",
    MCP_PATH,
    target,
  ]);
}

/** Removes ONLY the `/mcp` path handler on HTTPS 443; unrelated handlers stay untouched. */
export async function removeMcpForward(
  env: Record<string, string>,
  runFn: typeof runProcess,
): Promise<void> {
  await runServe(env, runFn, ["serve", `--https=${HTTPS_PORT}`, "--set-path", MCP_PATH, "off"]);
}

/** Full remote status for `GET /remote`, `POST /remote/enable`, and `POST /remote/disable`. */
export async function readRemoteResponse(
  port: number,
  env: Record<string, string>,
  runFn: typeof runProcess,
): Promise<RemoteResponse> {
  const ts = await tailscaleState(env, runFn);
  if (ts.state === "missing") {
    return {
      tailscale: { state: "missing", version: null, dnsName: null, https: false },
      forward: null,
      url: null,
      port,
    };
  }
  if (ts.state === "signed-out") {
    return {
      tailscale: { state: "signed-out", version: ts.version, dnsName: null, https: false },
      forward: null,
      url: null,
      port,
    };
  }
  const found = await readMcpForward(env, runFn);
  const forward =
    found === null
      ? null
      : { target: found.target, current: found.target === expectedTarget(port) };
  const url = forward !== null && ts.dnsName !== "" ? `https://${ts.dnsName}${MCP_PATH}` : null;
  return {
    tailscale: {
      state: "ready",
      version: ts.version,
      dnsName: ts.dnsName || null,
      https: ts.https,
    },
    forward,
    url,
    port,
  };
}

/** Compact remote status for `POST /doctor`. */
export async function readRemoteReport(
  port: number,
  env: Record<string, string>,
  runFn: typeof runProcess,
): Promise<RemoteReport> {
  const res = await readRemoteResponse(port, env, runFn);
  return {
    tailscale: res.tailscale.state,
    enabled: res.forward?.current === true,
    url: res.url,
  };
}

export function assertEnablePreconditions(ts: TailscaleState): void {
  if (ts.state === "missing") {
    throw new DaemonError("tailscale is not installed or not on the daemon's PATH", {
      code: "remote-tailscale-missing",
      hint: SYMLINK_HINT,
    });
  }
  if (ts.state === "signed-out") {
    throw new DaemonError(`tailscale is signed out (${ts.backendState})`, {
      code: "remote-tailscale-signed-out",
      hint: "Run `tailscale up` to sign in, then try `agn remote enable` again.",
    });
  }
  if (!ts.https || ts.dnsName === "") {
    throw new DaemonError("HTTPS certificates are not enabled on your tailnet", {
      code: "remote-https-disabled",
      hint: "Enable MagicDNS and HTTPS certificates in the Tailscale admin console, then retry.",
    });
  }
}

export function expectedTarget(port: number): string {
  return `http://127.0.0.1:${port}${MCP_PATH}`;
}

async function readVersion(
  env: Record<string, string>,
  runFn: typeof runProcess,
): Promise<string | null | "missing"> {
  try {
    const res = await runFn("tailscale", ["version"], { env, timeoutMs: TAILSCALE_TIMEOUT_MS });
    const first = res.stdout.trim().split("\n")[0]?.trim() ?? "";
    return first === "" ? null : first;
  } catch (cause) {
    if (cause instanceof ProcessError && cause.code === "process-not-found") {
      return "missing";
    }
    return null;
  }
}

async function runTailscale(
  env: Record<string, string>,
  runFn: typeof runProcess,
  args: string[],
): Promise<string | "missing"> {
  try {
    const res = await runFn("tailscale", args, { env, timeoutMs: TAILSCALE_TIMEOUT_MS });
    return res.stdout;
  } catch (cause) {
    if (cause instanceof ProcessError && cause.code === "process-not-found") {
      return "missing";
    }
    throw serveFailed(cause);
  }
}

async function runServe(
  env: Record<string, string>,
  runFn: typeof runProcess,
  args: string[],
): Promise<void> {
  try {
    await runFn("tailscale", args, { env, timeoutMs: TAILSCALE_TIMEOUT_MS });
  } catch (cause) {
    if (cause instanceof ProcessError && cause.code === "process-not-found") {
      throw new DaemonError("tailscale is not installed or not on the daemon's PATH", {
        code: "remote-tailscale-missing",
        hint: SYMLINK_HINT,
      });
    }
    throw serveFailed(cause);
  }
}

function serveFailed(cause: unknown): DaemonError {
  const detail =
    cause instanceof ProcessError && cause.stderr.trim() !== ""
      ? cause.stderr.trim().split("\n").slice(-3).join("; ")
      : cause instanceof Error
        ? cause.message
        : String(cause);
  return new DaemonError(`tailscale serve failed: ${detail}`, {
    code: "remote-serve-failed",
    hint: "Check `tailscale serve status` and your Tailscale permissions.",
    cause,
  });
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
