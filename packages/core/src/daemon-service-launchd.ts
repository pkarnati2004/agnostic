import { join } from "node:path";
import {
  CTL_TIMEOUT_MS,
  exitedNonZero,
  runCtl,
  SERVICE_LABEL,
  type ServiceDeps,
  type ServiceManager,
  type ServiceSpec,
} from "./daemon-service-manager.js";

const THROTTLE_SECONDS = 10;

/**
 * A per-user LaunchAgent. `KeepAlive.SuccessfulExit false` restarts a crash and leaves a clean
 * `agnd stop` stopped; the throttle keeps a `port-in-use` exit from spinning. No `ProcessType`:
 * `Background` would throttle the agents agnd runs under tmux. `AbandonProcessGroup` keeps launchd
 * from killing the tmux server agnd started, and every task session with it, when agnd exits.
 */
export const launchdManager: ServiceManager = {
  platform: "launchd",
  name: SERVICE_LABEL,
  file: (userHome) => join(userHome, "Library", "LaunchAgents", `${SERVICE_LABEL}.plist`),
  render,
  home: (text) => {
    const match = /<key>AGNOSTIC_HOME<\/key>\s*<string>([^<]*)<\/string>/.exec(text);
    return match?.[1] === undefined ? null : unescapeXml(match[1]);
  },
  commands: (deps) => [
    `launchctl bootout ${target(deps.uid)}`,
    `launchctl bootstrap ${domain(deps.uid)} ${launchdManager.file(deps.userHome)}`,
  ],
  load: async (deps) => {
    await runCtl(deps, "launchctl", [
      "bootstrap",
      domain(deps.uid),
      launchdManager.file(deps.userHome),
    ]);
  },
  unload: async (deps) => {
    await runCtl(deps, "launchctl", ["bootout", target(deps.uid)]);
  },
  start: async (deps, replace) => {
    await runCtl(deps, "launchctl", ["kickstart", ...(replace ? ["-k"] : []), target(deps.uid)]);
  },
  status,
  // bootout already dropped the job; launchd never caches the plist itself.
  afterRemove: () => Promise.resolve(),
};

async function status(deps: ServiceDeps): Promise<{ loaded: boolean; pid: number | null }> {
  let text: string;
  try {
    text = (await deps.run("launchctl", ["print", target(deps.uid)], { timeoutMs: CTL_TIMEOUT_MS }))
      .stdout;
  } catch (cause) {
    // launchctl print answers non-zero for a label it does not know: the job is not loaded.
    if (exitedNonZero(cause)) {
      return { loaded: false, pid: null };
    }
    throw cause;
  }
  // Top-level keys sit at one tab; nested blocks (environment, endpoints) at two or more.
  const pid = /^\tpid = (\d+)$/m.exec(text)?.[1];
  return { loaded: true, pid: pid === undefined ? null : Number(pid) };
}

function render(spec: ServiceSpec): string {
  const strings = (values: string[]) =>
    values.map((value) => `    <string>${escapeXml(value)}</string>`);
  const env = Object.entries(spec.env).flatMap(([key, value]) => [
    `    <key>${escapeXml(key)}</key>`,
    `    <string>${escapeXml(value)}</string>`,
  ]);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    "<dict>",
    "  <key>Label</key>",
    `  <string>${SERVICE_LABEL}</string>`,
    "  <key>ProgramArguments</key>",
    "  <array>",
    ...strings(spec.argv),
    "  </array>",
    "  <key>EnvironmentVariables</key>",
    "  <dict>",
    ...env,
    "  </dict>",
    "  <key>RunAtLoad</key>",
    "  <true/>",
    "  <key>KeepAlive</key>",
    "  <dict>",
    "    <key>SuccessfulExit</key>",
    "    <false/>",
    "  </dict>",
    "  <key>AbandonProcessGroup</key>",
    "  <true/>",
    "  <key>ThrottleInterval</key>",
    `  <integer>${THROTTLE_SECONDS}</integer>`,
    "  <key>StandardOutPath</key>",
    `  <string>${escapeXml(spec.logFile)}</string>`,
    "  <key>StandardErrorPath</key>",
    `  <string>${escapeXml(spec.logFile)}</string>`,
    "  <key>WorkingDirectory</key>",
    `  <string>${escapeXml(spec.workingDirectory)}</string>`,
    "</dict>",
    "</plist>",
    "",
  ].join("\n");
}

function domain(uid: number): string {
  return `gui/${uid}`;
}

function target(uid: number): string {
  return `${domain(uid)}/${SERVICE_LABEL}`;
}

const XML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => XML_ESCAPES[char] ?? char);
}

function unescapeXml(value: string): string {
  return value.replace(/&(amp|lt|gt|quot|apos);/g, (entity) => {
    const found = Object.entries(XML_ESCAPES).find(([, escaped]) => escaped === entity);
    return found?.[0] ?? entity;
  });
}
