import { join } from "node:path";
import {
  runCtl,
  type ServiceDeps,
  type ServiceManager,
  type ServiceSpec,
  type ServiceStatus,
} from "./daemon-service-manager.js";

const UNIT = "agnd.service";
const RESTART_SECONDS = 5;

/**
 * A user unit. `Restart=on-failure` restarts a crash and leaves a clean `agnd stop` stopped, the
 * same policy as launchd's `KeepAlive.SuccessfulExit false`. `KillMode=process` stops only agnd, so
 * the tmux server it started, and every task session with it, outlives a stop or a restart.
 */
export const systemdManager: ServiceManager = {
  platform: "systemd",
  name: UNIT,
  file: (userHome) => join(userHome, ".config", "systemd", "user", UNIT),
  render,
  home: (text) => {
    const match = /^Environment="AGNOSTIC_HOME=((?:[^"\\]|\\.)*)"$/m.exec(text);
    return match?.[1] === undefined ? null : unquote(match[1]);
  },
  commands: () => [
    `systemctl --user disable --now ${UNIT}`,
    "systemctl --user daemon-reload",
    `systemctl --user enable --now ${UNIT}`,
  ],
  load: async (deps) => {
    await runCtl(deps, "systemctl", ["--user", "daemon-reload"]);
    await runCtl(deps, "systemctl", ["--user", "enable", "--now", UNIT]);
  },
  unload: async (deps) => {
    await runCtl(deps, "systemctl", ["--user", "disable", "--now", UNIT]);
  },
  start: async (deps, replace) => {
    await runCtl(deps, "systemctl", ["--user", replace ? "restart" : "start", UNIT]);
  },
  status,
  // systemd keeps a removed unit in memory until it is told to read the directory again.
  afterRemove: async (deps) => {
    await runCtl(deps, "systemctl", ["--user", "daemon-reload"]);
  },
};

async function status(deps: ServiceDeps): Promise<ServiceStatus> {
  const text = await runCtl(deps, "systemctl", [
    "--user",
    "show",
    UNIT,
    "-p",
    "MainPID",
    "-p",
    "ActiveState",
    "-p",
    "UnitFileState",
  ]);
  const fields = new Map(
    text.split("\n").map((line) => {
      const at = line.indexOf("=");
      return [line.slice(0, at), line.slice(at + 1)] as const;
    }),
  );
  const pid = Number(fields.get("MainPID") ?? 0);
  const active = ["active", "activating", "reloading"].includes(fields.get("ActiveState") ?? "");
  return {
    loaded: active || fields.get("UnitFileState") === "enabled",
    pid: Number.isInteger(pid) && pid > 0 ? pid : null,
  };
}

function render(spec: ServiceSpec): string {
  const env = Object.entries(spec.env).map(
    ([key, value]) => `Environment=${quote(`${key}=${value}`)}`,
  );
  return [
    "[Unit]",
    "Description=agnostic daemon (agnd)",
    "",
    "[Service]",
    `ExecStart=${spec.argv.map(execArg).join(" ")}`,
    "Restart=on-failure",
    `RestartSec=${RESTART_SECONDS}`,
    "KillMode=process",
    ...env,
    `StandardOutput=append:${specifiers(spec.logFile)}`,
    `StandardError=append:${specifiers(spec.logFile)}`,
    `WorkingDirectory=${specifiers(spec.workingDirectory)}`,
    "",
    "[Install]",
    "WantedBy=default.target",
    "",
  ].join("\n");
}

/** `%` starts a systemd specifier anywhere in a unit file; `%%` is a literal one. */
function specifiers(value: string): string {
  return value.replaceAll("%", "%%");
}

function quote(value: string): string {
  return `"${specifiers(value).replace(/[\\"]/g, (char) => `\\${char}`)}"`;
}

/** ExecStart also expands `$NAME`, so a literal dollar is `$$`; a plain word needs no quotes. */
function execArg(value: string): string {
  const literal = value.replaceAll("$", "$$$$");
  return /^[\w\-./:=@+,]+$/.test(literal) ? specifiers(literal) : quote(literal);
}

function unquote(value: string): string {
  return value.replace(/\\(.)/g, "$1").replaceAll("%%", "%");
}
