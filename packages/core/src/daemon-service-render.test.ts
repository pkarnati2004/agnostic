import { describe, expect, it } from "vitest";
import { renderService, serviceFile } from "./daemon-service.js";
import { launchdManager } from "./daemon-service-launchd.js";
import type { ServiceSpec } from "./daemon-service-manager.js";
import { systemdManager } from "./daemon-service-systemd.js";

const SPEC: ServiceSpec = {
  argv: ["/opt/node 22/bin/node", "--import", "tsx", "/src/a&b/main.ts", "run"],
  env: {
    PATH: "/usr/bin:/opt/R&D bin",
    HOME: "/Users/dev",
    LANG: "en_US.UTF-8",
    AGNOSTIC_HOME: "/Users/dev/.agnostic 100%",
  },
  logFile: "/Users/dev/.agnostic/logs/agnd.log",
  workingDirectory: "/Users/dev",
};

describe("the launchd plist", () => {
  const text = renderService("launchd", SPEC);

  it("names the label and runs the argv in order with run last", () => {
    expect(text).toContain("<key>Label</key>\n  <string>dev.agnostic.agnd</string>");
    const args = [...text.matchAll(/^ {4}<string>(.*)<\/string>$/gm)].map((m) => m[1]);
    expect(args.slice(0, 5)).toEqual([
      "/opt/node 22/bin/node",
      "--import",
      "tsx",
      "/src/a&amp;b/main.ts",
      "run",
    ]);
  });

  it("restarts a crash but not a clean exit, throttled, and logs both streams to one file", () => {
    expect(text).toContain(
      "<key>KeepAlive</key>\n  <dict>\n    <key>SuccessfulExit</key>\n    <false/>",
    );
    expect(text).toContain("<key>RunAtLoad</key>\n  <true/>");
    expect(text).toContain("<key>ThrottleInterval</key>\n  <integer>10</integer>");
    expect(text).toContain(
      "<key>StandardOutPath</key>\n  <string>/Users/dev/.agnostic/logs/agnd.log",
    );
    expect(text).toContain(
      "<key>StandardErrorPath</key>\n  <string>/Users/dev/.agnostic/logs/agnd.log",
    );
    expect(text).toContain("<key>WorkingDirectory</key>\n  <string>/Users/dev</string>");
    expect(text).not.toContain("ProcessType");
  });

  it("leaves the tmux server agnd started running when agnd exits", () => {
    expect(text).toContain("<key>AbandonProcessGroup</key>\n  <true/>");
  });

  it("carries exactly the four env keys, escaped", () => {
    const keys = [...text.matchAll(/^ {4}<key>(.*)<\/key>$/gm)].map((m) => m[1]);
    expect(keys.filter((key) => key !== "SuccessfulExit")).toEqual([
      "PATH",
      "HOME",
      "LANG",
      "AGNOSTIC_HOME",
    ]);
    expect(text).toContain("<string>/usr/bin:/opt/R&amp;D bin</string>");
  });

  it("reads back the home it was written with", () => {
    expect(launchdManager.home(text)).toBe("/Users/dev/.agnostic 100%");
  });
});

describe("the systemd unit", () => {
  const text = renderService("systemd", SPEC);

  it("quotes arguments with spaces, doubles %, and keeps run last", () => {
    expect(text).toContain(
      'ExecStart="/opt/node 22/bin/node" --import tsx "/src/a&b/main.ts" run\n',
    );
  });

  it("restarts on failure only and appends both streams to the log", () => {
    expect(text).toContain("Restart=on-failure\nRestartSec=5\n");
    expect(text).toContain("StandardOutput=append:/Users/dev/.agnostic/logs/agnd.log\n");
    expect(text).toContain("StandardError=append:/Users/dev/.agnostic/logs/agnd.log\n");
    expect(text).toContain("WorkingDirectory=/Users/dev\n");
    expect(text).toContain("[Install]\nWantedBy=default.target\n");
    expect(text).toContain("Description=agnostic daemon (agnd)");
  });

  it("stops only agnd, so the tmux server it started outlives a stop or restart", () => {
    const service = text.slice(text.indexOf("[Service]"), text.indexOf("[Install]"));
    expect(service).toContain("\nKillMode=process\n");
  });

  it("carries exactly the four env keys, quoted", () => {
    const lines = text.split("\n").filter((line) => line.startsWith("Environment="));
    expect(lines).toEqual([
      'Environment="PATH=/usr/bin:/opt/R&D bin"',
      'Environment="HOME=/Users/dev"',
      'Environment="LANG=en_US.UTF-8"',
      'Environment="AGNOSTIC_HOME=/Users/dev/.agnostic 100%%"',
    ]);
  });

  it("escapes $ and quotes in ExecStart, and reads back the home", () => {
    const odd = renderService("systemd", { ...SPEC, argv: ['/a "b"/$x', "run"] });
    expect(odd).toContain('ExecStart="/a \\"b\\"/$$x" run\n');
    expect(systemdManager.home(text)).toBe("/Users/dev/.agnostic 100%");
  });
});

describe("serviceFile", () => {
  it("puts each unit in the user's own directory for it", () => {
    expect(serviceFile("/h", "launchd")).toBe("/h/Library/LaunchAgents/dev.agnostic.agnd.plist");
    expect(serviceFile("/h", "systemd")).toBe("/h/.config/systemd/user/agnd.service");
    expect(launchdManager.file("/h")).toBe(serviceFile("/h", "launchd"));
  });
});
