// A zone that is not UTC, so a formatter that reads getUTC* instead of local time fails here.
const zone = process.env.TZ;
process.env.TZ = "America/New_York";

import {
  type AddScheduleRequest,
  agnosticPaths,
  DaemonApiError,
  type DaemonClient,
  type ScheduleRow,
} from "@agnostic/core";
import { afterAll, describe, expect, it, vi } from "vitest";
import { runMain } from "../program.js";
import { createTestContext } from "../test-context.js";
import { run } from "./bot-fixture.js";
import { scheduleCommand } from "./schedule.js";

const PATHS = agnosticPaths("/home/.agnostic");

afterAll(() => {
  if (zone === undefined) {
    delete process.env.TZ;
  } else {
    process.env.TZ = zone;
  }
});

function row(over: Partial<ScheduleRow> = {}): ScheduleRow {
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
    nextRunAt: "2026-12-10T11:00:00.000Z",
    createdAt: "2026-12-10T10:00:00.000Z",
    updatedAt: "2026-12-10T10:00:00.000Z",
    problem: null,
    ...over,
  };
}

function cli(client: Partial<DaemonClient> = {}) {
  const test = createTestContext({ paths: PATHS, cwd: "/work", client });
  const parse = (args: string[]) => scheduleCommand(test.ctx).parseAsync(args, { from: "user" });
  const main = (...args: string[]) => runMain(["node", "agn", "schedule", ...args], test.ctx);
  return { ...test, parse, main };
}

const refusal = new DaemonApiError("the daemon says no", {
  code: "schedule-not-found",
  status: 404,
  hint: "Run agn schedule list to see the ids.",
});

describe("agn schedule list rows", () => {
  it("shows a watch row with no next time and the folder as its trigger", async () => {
    const trigger = { kind: "watch" as const, path: "/m/in", quietMs: 30_000, gapMs: 300_000 };
    const test = cli({
      listSchedules: () => Promise.resolve({ schedules: [row({ trigger, nextRunAt: null })] }),
    });
    await test.parse(["list"]);
    expect(test.out[1]).toMatch(/^s4k8m2pqrs {2}daily {2}watch \/m\/in {2}- {2}.*on$/);
  });

  it("shows - for next on a paused row even when the daemon sent a time", async () => {
    const test = cli({
      listSchedules: () => Promise.resolve({ schedules: [row({ enabled: false })] }),
    });
    await test.parse(["list"]);
    expect(test.out[1]).toContain("paused");
    expect(test.out[1]).not.toContain("2026-12-10 06:00");
  });

  it("shows a problem over on and paused", async () => {
    const test = cli({
      listSchedules: () =>
        Promise.resolve({ schedules: [row({ problem: "watch path missing", enabled: false })] }),
    });
    await test.parse(["list"]);
    expect(test.out[1]).toMatch(/problem: watch path missing$/);
  });

  it("shows the next time of an every row in the local zone, not UTC", async () => {
    const test = cli({ listSchedules: () => Promise.resolve({ schedules: [row()] }) });
    await test.parse(["list"]);
    expect(test.out[1]).toContain("every 1h");
    // 11:00Z is 06:00 in New York in December.
    expect(test.out[1]).toContain("2026-12-10 06:00");
    expect(test.out[1]).not.toContain("11:00");
  });

  it("shows a last time that crosses midnight in the local date", async () => {
    const test = cli({
      listSchedules: () =>
        Promise.resolve({ schedules: [row({ lastRunAt: "2026-12-10T03:30:00.000Z" })] }),
    });
    await test.parse(["list"]);
    expect(test.out[1]).toContain("2026-12-09 22:30");
  });
});

describe("agn schedule add requests", () => {
  function adder() {
    const added: AddScheduleRequest[] = [];
    const addSchedule = vi.fn((body: AddScheduleRequest) => {
      added.push(body);
      return Promise.resolve({ schedule: row() });
    });
    return { added, addSchedule };
  }

  it("keeps an absolute --watch path as it is", async () => {
    const { added, addSchedule } = adder();
    await cli({ addSchedule }).parse(["add", "daily", "--watch", "/abs/in"]);
    expect(added[0]?.trigger).toMatchObject({ kind: "watch", path: "/abs/in" });
  });

  it("leaves catchUp, repo and prompt out when not passed", async () => {
    const { added, addSchedule } = adder();
    await cli({ addSchedule }).parse(["add", "daily", "--daily", "08:30"]);
    expect(Object.keys(added[0] ?? {}).sort()).toEqual(["bot", "trigger"]);
  });

  it("sends catchUp for --every too and leaves the refusal to the daemon", async () => {
    const { added, addSchedule } = adder();
    await cli({ addSchedule }).parse(["add", "daily", "--every", "1h", "--catch-up"]);
    expect(added[0]).toMatchObject({ catchUp: true });
  });

  it("sends no request for a repo nothing matches", async () => {
    const { addSchedule } = adder();
    const test = cli({ addSchedule, listRepos: () => Promise.resolve({ repos: [], cursor: 0 }) });
    expect(await test.main("add", "daily", "--every", "1h", "--repo", "nope")).toBe(1);
    expect(addSchedule).not.toHaveBeenCalled();
    expect(test.err[0]).toContain("nope");
  });

  it("sends no request for a bad trigger", async () => {
    const { addSchedule } = adder();
    const test = cli({ addSchedule });
    expect(await test.main("add", "daily", "--every", "1441m")).toBe(1);
    expect(test.err[0]).toMatch(/^agn: .*--every/);
    expect(test.err[1]).toMatch(/^ {2}hint: /);
    expect(addSchedule).not.toHaveBeenCalled();
  });
});

describe("agn schedule by id", () => {
  it.each([
    ["pause", "pauseSchedule"],
    ["resume", "resumeSchedule"],
    ["remove", "removeSchedule"],
    ["run-now", "runSchedule"],
  ] as const)("passes the prefix of %s through unchanged", async (verb, method) => {
    const call = vi.fn(() => Promise.resolve({ schedule: row(), task: run, attach: null }));
    await cli({ [method]: call }).parse([verb, "s4k8"]);
    expect(call).toHaveBeenCalledWith("s4k8");
  });

  it.each([
    ["pause", "pauseSchedule"],
    ["resume", "resumeSchedule"],
    ["remove", "removeSchedule"],
    ["run-now", "runSchedule"],
    ["list", "listSchedules"],
  ] as const)(
    "prints a daemon error of %s as message then hint and exits 1",
    async (verb, method) => {
      const test = cli({ [method]: () => Promise.reject(refusal) });
      const args = verb === "list" ? [verb] : [verb, "s9"];
      expect(await test.main(...args)).toBe(1);
      expect(test.err).toEqual([
        "agn: the daemon says no",
        "  hint: Run agn schedule list to see the ids.",
      ]);
      expect(test.out).toEqual([]);
    },
  );

  it("prints the resumed row's folder for a watch schedule", async () => {
    const trigger = { kind: "watch" as const, path: "/m/in", quietMs: 30_000, gapMs: 300_000 };
    const test = cli({
      resumeSchedule: () => Promise.resolve({ schedule: row({ trigger, nextRunAt: null }) }),
    });
    await test.parse(["resume", "s4k8"]);
    expect(test.out).toEqual(["resumed s4k8m2pqrs", "watching: /m/in"]);
  });

  it("exits 2 for an unknown subcommand", async () => {
    const test = cli();
    expect(await test.main("explode")).toBe(2);
    expect(test.out).toEqual([]);
  });

  it("exits 2 when an id is missing", async () => {
    expect(await cli().main("pause")).toBe(2);
  });
});
