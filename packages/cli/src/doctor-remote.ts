import {
  type DoctorResponse,
  type HostReport,
  type MemoryReport,
  type RemoteReport,
  type ScheduleRow,
  type ServiceReport,
  serviceName,
} from "@agnostic/core";

export type CheckState = "ok" | "warn" | "fail" | "n/a";
export type CheckName = "service" | "awake" | "remote" | "agents" | "memory" | "schedules";
export type RemoteCheck = { name: CheckName; state: CheckState; text: string; hint: string | null };

const AWAKE_HINTS: Record<HostReport["platform"], string> = {
  darwin: "sudo pmset -c sleep 0; keep the lid open or attach a display",
  linux: "sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target",
  other: "check it yourself: pmset -g or systemctl status sleep.target",
};

const AWAKE_UNKNOWN_HINTS: Record<HostReport["platform"], string> = {
  darwin: "check it yourself: pmset -g",
  linux: "check it yourself: systemctl status sleep.target",
  other: "check it yourself: pmset -g or systemctl status sleep.target",
};

/** What an always-on host needs, read from one doctor response. */
export function remoteChecks(response: DoctorResponse): RemoteCheck[] {
  return [
    serviceCheck(response.service, response.host),
    awakeCheck(response.host),
    remoteCheck(response.remote, response.host),
    agentsCheck(response),
    memoryCheck(response.memory),
    schedulesCheck(response.schedules),
  ];
}

/** One line per check, a hint under each that needs fixing, then the count of what fails. */
export function remoteLines(checks: RemoteCheck[]): string[] {
  const lines: string[] = [];
  for (const check of checks) {
    lines.push(`${check.state.padEnd(4)}  ${check.name}: ${check.text}`);
    if (check.hint !== null && (check.state === "fail" || check.state === "warn")) {
      lines.push(`      hint: ${check.hint}`);
    }
  }
  const failing = checks.filter((check) => check.state === "fail").length;
  lines.push(failing === 0 ? "ready: yes" : `ready: no (${failing} to fix)`);
  return lines;
}

/** A warning is worth reading but does not stop the machine serving; a failure does. */
export function remoteReady(checks: RemoteCheck[]): boolean {
  return checks.every((check) => check.state !== "fail");
}

function check(
  name: CheckName,
  state: CheckState,
  text: string,
  hint: string | null = null,
): RemoteCheck {
  return { name, state, text, hint };
}

function serviceCheck(service: ServiceReport, host: HostReport): RemoteCheck {
  if (host.container) {
    return check("service", "n/a", "the container runtime restarts agnd");
  }
  if (service.platform === null) {
    return check("service", "n/a", "not available on this system");
  }
  if (service.reason !== undefined) {
    return check("service", "warn", `unknown (${service.reason})`, "agn daemon status");
  }
  if (!service.installed) {
    return check("service", "fail", "not installed", "agn daemon install");
  }
  const name = serviceName(service.platform);
  if (!service.loaded) {
    return check("service", "fail", `${name} installed but not loaded`, "agn daemon start");
  }
  if (service.runsThisDaemon) {
    return check("service", "ok", `${service.platform} ${name}, loaded, running this daemon`);
  }
  return check(
    "service",
    "warn",
    `${service.platform} ${name} loaded, but this daemon was started from a terminal`,
    "agn daemon restart",
  );
}

function awakeCheck(host: HostReport): RemoteCheck {
  switch (host.awake) {
    case "always":
      return check("awake", "ok", `sleep is off (${host.awakeDetail})`);
    case "may-sleep":
      return check("awake", "fail", `this machine ${host.awakeDetail}`, AWAKE_HINTS[host.platform]);
    case "unknown":
      return check(
        "awake",
        "warn",
        `could not read the sleep setting (${host.awakeDetail})`,
        AWAKE_UNKNOWN_HINTS[host.platform],
      );
    case "not-applicable":
      return check("awake", "n/a", "the host decides; see docs/self-host.md");
  }
}

function remoteCheck(remote: RemoteReport, host: HostReport): RemoteCheck {
  if (host.container) {
    return check(
      "remote",
      "n/a",
      "tailscale runs on the host: check with tailscale serve status there",
    );
  }
  if (remote.enabled && remote.url !== null) {
    return check("remote", "ok", remote.url);
  }
  if (remote.tailscale === "missing") {
    return check(
      "remote",
      "fail",
      "off (tailscale not installed)",
      "install Tailscale, then agn remote enable",
    );
  }
  if (remote.tailscale === "signed-out") {
    return check(
      "remote",
      "fail",
      "off (tailscale signed out)",
      "tailscale up, then agn remote enable",
    );
  }
  return check("remote", "fail", "off", "agn remote enable");
}

/** An agent a bot can run on: installed, in `unattended`, and signed in. */
function agentsCheck(response: DoctorResponse): RemoteCheck {
  const able = response.harnesses.filter(
    (row) => row.path !== null && response.unattended.includes(row.harness),
  );
  const signedIn = able.filter((row) => row.login === "logged-in").map((row) => row.harness);
  if (signedIn.length > 0) {
    return check("agents", "ok", `${signedIn.join(", ")} signed in and can run unattended`);
  }
  const unknown = able.filter((row) => row.login === "unknown").map((row) => row.harness);
  if (unknown.length > 0) {
    return check(
      "agents",
      "warn",
      `login unknown for ${unknown.join(", ")}`,
      "start it once by hand, then agn doctor",
    );
  }
  return check(
    "agents",
    "fail",
    "no signed-in agent can run unattended",
    agentsHint(response, able),
  );
}

/** Sign in to what is installed; install only when nothing that can run unattended is here. */
function agentsHint(response: DoctorResponse, installed: DoctorResponse["harnesses"]): string {
  if (installed.length > 0) {
    const ids = installed.map((row) => row.harness).join(" or ");
    return `sign in to ${ids} on this machine, then agn doctor`;
  }
  if (response.unattended.length === 0) {
    return "no agent agn supports can run unattended";
  }
  return `install ${response.unattended.join(" or ")} on this machine and sign in, then agn doctor`;
}

function memoryCheck(memory: MemoryReport): RemoteCheck {
  if (memory.path === null) {
    return check("memory", "fail", "not set", "agn memory init");
  }
  if (!memory.present) {
    return check(
      "memory",
      "fail",
      `${memory.path} is set but missing`,
      `create it, or agn memory init ${memory.path}`,
    );
  }
  return check("memory", "ok", memory.path);
}

function schedulesCheck(schedules: ScheduleRow[]): RemoteCheck {
  if (schedules.length === 0) {
    return check("schedules", "ok", "none");
  }
  const problems = schedules.filter((row) => row.problem !== null).length;
  if (problems === 0) {
    return check("schedules", "ok", `${schedules.length}, none with a problem`);
  }
  return check(
    "schedules",
    "warn",
    `${problems} of ${schedules.length} with a problem`,
    "agn schedule list",
  );
}
