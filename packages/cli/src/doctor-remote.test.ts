import type { DoctorResponse, HostReport, ScheduleRow, ServiceReport } from "@agnostic/core";
import { describe, expect, it } from "vitest";
import { doctorResponse, harnessReport } from "./commands/doctor-fixture.js";
import { type CheckName, type RemoteCheck, remoteChecks, remoteLines } from "./doctor-remote.js";

const LOADED: ServiceReport = {
  platform: "launchd",
  installed: true,
  file: "/Users/dev/Library/LaunchAgents/dev.agnostic.agnd.plist",
  loaded: true,
  runsThisDaemon: true,
};
const CONTAINER: HostReport = {
  platform: "linux",
  container: true,
  awake: "not-applicable",
  awakeDetail: null,
};

function schedule(problem: string | null): ScheduleRow {
  return {
    id: "s4k8m2pqrs",
    bot: "daily",
    trigger: { kind: "every", everyMs: 3_600_000 },
    enabled: true,
    catchUp: false,
    repoId: null,
    prompt: null,
    lastRunAt: null,
    lastTaskId: null,
    nextRunAt: null,
    createdAt: "2026-12-10T10:00:00.000Z",
    updatedAt: "2026-12-10T10:00:00.000Z",
    problem,
  };
}

function checkOf(name: CheckName, over: Partial<DoctorResponse>): RemoteCheck | undefined {
  return remoteChecks(doctorResponse(over)).find((check) => check.name === name);
}

describe("remoteChecks: service", () => {
  it("is ok when the loaded service runs this daemon", () => {
    expect(checkOf("service", { service: LOADED })).toEqual({
      name: "service",
      state: "ok",
      text: "launchd dev.agnostic.agnd, loaded, running this daemon",
      hint: null,
    });
  });

  it("warns when a terminal daemon answers instead of the service", () => {
    expect(checkOf("service", { service: { ...LOADED, runsThisDaemon: false } })).toMatchObject({
      state: "warn",
      text: "launchd dev.agnostic.agnd loaded, but this daemon was started from a terminal",
      hint: "agn daemon restart",
    });
  });

  it("fails when not installed, and when installed but not loaded", () => {
    expect(checkOf("service", {})).toMatchObject({
      state: "fail",
      text: "not installed",
      hint: "agn daemon install",
    });
    const unit = { ...LOADED, platform: "systemd" as const, loaded: false };
    expect(checkOf("service", { service: unit })).toMatchObject({
      state: "fail",
      text: "agnd.service installed but not loaded",
      hint: "agn daemon start",
    });
  });

  it("warns when the manager could not be asked", () => {
    const service = { ...LOADED, reason: "launchctl exited with code 1" };
    expect(checkOf("service", { service })).toMatchObject({
      state: "warn",
      text: "unknown (launchctl exited with code 1)",
      hint: "agn daemon status",
    });
  });

  it("is n/a with no service manager, and in a container", () => {
    const service = { ...LOADED, platform: null };
    expect(checkOf("service", { service })).toMatchObject({
      state: "n/a",
      text: "not available on this system",
    });
    expect(checkOf("service", { host: CONTAINER })).toMatchObject({
      state: "n/a",
      text: "the container runtime restarts agnd",
    });
  });
});

describe("remoteChecks: awake", () => {
  const host = (over: Partial<HostReport>): HostReport => ({
    platform: "darwin",
    container: false,
    awake: "always",
    awakeDetail: "pmset sleep 0",
    ...over,
  });

  it("is ok when sleep is off", () => {
    expect(checkOf("awake", { host: host({}) })).toMatchObject({
      state: "ok",
      text: "sleep is off (pmset sleep 0)",
    });
  });

  it("fails when the machine may sleep, with the platform's hint", () => {
    const detail = "sleeps after 10 min on this power source";
    expect(checkOf("awake", { host: host({ awake: "may-sleep", awakeDetail: detail }) })).toEqual({
      name: "awake",
      state: "fail",
      text: `this machine ${detail}`,
      hint: "sudo pmset -c sleep 0; keep the lid open or attach a display",
    });
    const linux = host({ platform: "linux", awake: "may-sleep", awakeDetail: "x" });
    expect(checkOf("awake", { host: linux })?.hint).toBe(
      "sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target",
    );
  });

  it("warns when the setting could not be read", () => {
    const unread = host({ awake: "unknown", awakeDetail: "pmset is not on the daemon's PATH" });
    expect(checkOf("awake", { host: unread })).toMatchObject({
      state: "warn",
      text: "could not read the sleep setting (pmset is not on the daemon's PATH)",
      hint: "check it yourself: pmset -g",
    });
  });

  it("is n/a in a container", () => {
    expect(checkOf("awake", { host: CONTAINER })).toMatchObject({
      state: "n/a",
      text: "the host decides; see docs/self-host.md",
    });
  });
});

describe("remoteChecks: agents", () => {
  it("is ok for a signed-in agent that can run unattended", () => {
    expect(checkOf("agents", { harnesses: [harnessReport({})] })).toMatchObject({
      state: "ok",
      text: "claude-code signed in and can run unattended",
    });
  });

  it("warns when the only able agent's login is unknown", () => {
    const harnesses = [harnessReport({ login: "unknown" })];
    expect(checkOf("agents", { harnesses })).toMatchObject({
      state: "warn",
      text: "login unknown for claude-code",
      hint: "start it once by hand, then agn doctor",
    });
  });

  it("fails with nothing installed, naming what unattended lists", () => {
    const harnesses = [harnessReport({ path: null, login: "logged-out" })];
    expect(checkOf("agents", { harnesses, unattended: ["codex", "claude-code"] })).toEqual({
      name: "agents",
      state: "fail",
      text: "no signed-in agent can run unattended",
      hint: "install codex or claude-code on this machine and sign in, then agn doctor",
    });
  });

  it("asks to sign in, not to install, when an able agent is installed but signed out", () => {
    const harnesses = [harnessReport({ login: "logged-out" })];
    expect(checkOf("agents", { harnesses })).toMatchObject({
      state: "fail",
      hint: "sign in to claude-code on this machine, then agn doctor",
    });
  });

  it("says no agent agn supports can run unattended when unattended is empty", () => {
    expect(checkOf("agents", { unattended: [] })).toMatchObject({
      state: "fail",
      hint: "no agent agn supports can run unattended",
    });
  });

  it("does not count a signed-in agent that cannot run unattended", () => {
    const harnesses = [harnessReport({})];
    expect(checkOf("agents", { harnesses, unattended: ["codex"] })?.state).toBe("fail");
  });
});

describe("remoteChecks: memory", () => {
  it("fails when not set, and when set but missing", () => {
    expect(checkOf("memory", {})).toMatchObject({
      state: "fail",
      text: "not set",
      hint: "agn memory init",
    });
    expect(checkOf("memory", { memory: { path: "/m", present: false } })).toMatchObject({
      state: "fail",
      text: "/m is set but missing",
      hint: "create it, or agn memory init /m",
    });
  });

  it("is ok with the path when the folder is there", () => {
    expect(checkOf("memory", { memory: { path: "/m", present: true } })).toMatchObject({
      state: "ok",
      text: "/m",
    });
  });
});

describe("remoteChecks: schedules", () => {
  it("is ok with none, and with none that has a problem", () => {
    expect(checkOf("schedules", {})?.text).toBe("none");
    const schedules = [schedule(null), schedule(null)];
    expect(checkOf("schedules", { schedules })).toMatchObject({
      state: "ok",
      text: "2, none with a problem",
    });
  });

  it("warns with k of n when some have a problem", () => {
    const schedules = [schedule("repo removed"), schedule(null), schedule(null)];
    expect(checkOf("schedules", { schedules })).toMatchObject({
      state: "warn",
      text: "1 of 3 with a problem",
      hint: "agn schedule list",
    });
  });
});

describe("remoteLines", () => {
  it("prints the six checks in order, hints under fail and warn, and counts fails only", () => {
    const host: HostReport = {
      platform: "darwin",
      container: false,
      awake: "may-sleep",
      awakeDetail: "sleeps after 10 min on this power source",
    };
    const checks = remoteChecks(doctorResponse({ host }));
    expect(checks.map((check) => check.name)).toEqual([
      "service",
      "awake",
      "remote",
      "agents",
      "memory",
      "schedules",
    ]);
    expect(remoteLines(checks)).toEqual([
      "fail  service: not installed",
      "      hint: agn daemon install",
      "fail  awake: this machine sleeps after 10 min on this power source",
      "      hint: sudo pmset -c sleep 0; keep the lid open or attach a display",
      "fail  remote: off (tailscale not installed)",
      "      hint: install Tailscale, then agn remote enable",
      "fail  agents: no signed-in agent can run unattended",
      "      hint: install claude-code or codex on this machine and sign in, then agn doctor",
      "fail  memory: not set",
      "      hint: agn memory init",
      "ok    schedules: none",
      "ready: no (5 to fix)",
    ]);
  });

  it("says ready: yes when only warnings and n/a remain", () => {
    const checks: RemoteCheck[] = [
      { name: "service", state: "n/a", text: "the container runtime restarts agnd", hint: null },
      { name: "agents", state: "warn", text: "login unknown for x", hint: "start it" },
    ];
    expect(remoteLines(checks)).toEqual([
      "n/a   service: the container runtime restarts agnd",
      "warn  agents: login unknown for x",
      "      hint: start it",
      "ready: yes",
    ]);
  });
});
