import type { ApiKeyReport, ConnectionRow, DoctorResponse, RemoteReport } from "@agnostic/core";

/** Whether Tailscale Serve forwards `/mcp` to this daemon. */
export function remoteDoctorLine(remote: RemoteReport): string {
  if (remote.enabled && remote.url !== null) {
    return `remote: ${remote.url}`;
  }
  if (remote.tailscale === "missing") {
    return "remote: off (tailscale not installed)";
  }
  if (remote.tailscale === "signed-out") {
    return "remote: off (tailscale signed out)";
  }
  return "remote: off";
}

/** One line per set provider key, naming whether the secret store or the daemon's env supplies it. */
export function keyLines(keys: ApiKeyReport[]): string[] {
  return keys
    .filter((key) => key.set)
    .map((key) => `keys: ${key.name}  set (${key.source ?? "environment"})`);
}

/** Which store holds secrets on this machine. */
export function secretStoreLine(store: DoctorResponse["secretStore"], secretsDir: string): string {
  return store === "keychain" ? "secrets: keychain" : `secrets: file ${secretsDir}`;
}

/** Summary of machine-level MCP connections and any installed harnesses that cannot receive them. */
export function connectionLines(connections: ConnectionRow[]): string[] {
  if (connections.length === 0) {
    return ["connections: none (agn connect add <name> --url <url> or --command <cmd>)"];
  }
  return ["connections:", ...connections.map((row) => `  ${formatConnection(row)}`)];
}

function formatConnection(row: ConnectionRow): string {
  const repos =
    row.repos === "all" ? "all" : row.repos.length === 0 ? "none" : row.repos.join(", ");
  const parts = [row.name, row.kind, `repos: ${repos}`];
  if (row.secrets.length > 0) {
    parts.push(row.secrets.map((s) => `${s.name} ${s.set ? "set" : "missing"}`).join(", "));
  }
  const unavailable = row.delivery.filter((d) => !d.available).map((d) => d.harness);
  if (unavailable.length > 0) {
    parts.push(`not available for ${unavailable.join(", ")}`);
  }
  return parts.join("  ");
}
