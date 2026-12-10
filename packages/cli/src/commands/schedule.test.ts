process.env.TZ = "UTC";

import {
  type AddScheduleRequest,
  agnosticPaths,
  DaemonApiError,
  type DaemonClient,
  type RepoListRow,
  type ScheduleRow,
  WeekdaySchema,
} from "@agnostic/core";
import { describe, expect, it } from "vitest";
import { runMain } from "../program.js";
import { createTestContext } from "../test-context.js";
import { run } from "./bot-fixture.js";
import { scheduleCommand } from "./schedule.js";

const PATHS = agnosticPaths("/home/.agnostic");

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

const api: RepoListRow = {
  id: "r7k2m4pqrs",
  path: "/work/api",
  kind: "git",
  name: "api",
  addedAt: "2026-09-11T10:00:00.000Z",
  status: "active",
  testCommand: null,
  pathPresent: true,
};

function cli(client: Partial<DaemonClient> = {}) {
  const added: AddScheduleRequest[] = [];
  const test = createTestContext({
    paths: PATHS,
    cwd: "/work",
    client: {
      addSchedule: (body) => {
        added.push(body);
        return Promise.resolve({
          schedule: row({
            trigger: body.trigger,
            nextRunAt: body.trigger.kind === "watch" ? null : "2026-12-10T11:00:00.000Z",
          }),
        });
      },
      listRepos: () => Promise.resolve({ repos: [api], cursor: 0 }),
      ...client,
    },
  });
  const parse = (args: string[]) => scheduleCommand(test.ctx).parseAsync(args, { from: "user" });
  return { ...test, added, parse };
}

describe("agn schedule add", () => {
  it("sends an every trigger and prints the schedule and its next run", async () => {
    const test = cli();
    await test.parse(["add", "daily", "--every", "1h"]);
    expect(test.added).toEqual([{ bot: "daily", trigger: { kind: "every", everyMs: 3_600_000 } }]);
    expect(test.out).toEqual([
      "scheduled s4k8m2pqrs: daily every 1h",
      "next:     2026-12-10 11:00",
    ]);
  });

  it("sends the weekdays and catchUp with --daily", async () => {
    const test = cli();
    await test.parse(["add", "daily", "--daily", "08:30", "--weekdays", "mon,tue", "--catch-up"]);
    expect(test.added).toEqual([
      {
        bot: "daily",
        trigger: { kind: "daily", time: "08:30", weekdays: ["mon", "tue"] },
        catchUp: true,
      },
    ]);
    expect(test.out[0]).toBe("scheduled s4k8m2pqrs: daily daily 08:30 mon,tue");
  });

  it("sends --watch as an absolute path against the cwd and prints the folder", async () => {
    const test = cli();
    await test.parse(["add", "daily", "--watch", "./inbox", "--quiet", "10s"]);
    expect(test.added[0]?.trigger).toEqual({
      kind: "watch",
      path: "/work/inbox",
      quietMs: 10_000,
      gapMs: 300_000,
    });
    expect(test.out).toEqual([
      "scheduled s4k8m2pqrs: daily watch /work/inbox",
      "watching: /work/inbox",
    ]);
  });

  it("resolves --repo to the repo's id and sends --prompt", async () => {
    const test = cli();
    await test.parse(["add", "daily", "--every", "1h", "--repo", "api", "--prompt", "triage"]);
    expect(test.added[0]).toMatchObject({ repo: "r7k2m4pqrs", prompt: "triage" });
  });

  it("refuses a --repo nothing matches before any request", async () => {
    const test = cli();
    await expect(
      test.parse(["add", "daily", "--every", "1h", "--repo", "nope"]),
    ).rejects.toMatchObject({ code: "repo-not-resolved" });
    expect(test.added).toEqual([]);
  });

  it("refuses a flag the parser refuses before any request, naming it", async () => {
    const test = cli({ listRepos: () => Promise.reject(new Error("asked the daemon")) });
    await expect(test.parse(["add", "daily", "--every", "30s"])).rejects.toMatchObject({
      code: "schedule-trigger-invalid",
      message: expect.stringContaining("--every"),
    });
    await expect(
      test.parse(["add", "daily", "--daily", "08:30", "--every", "1h", "--repo", "api"]),
    ).rejects.toMatchObject({ code: "schedule-trigger-invalid" });
    expect(test.added).toEqual([]);
  });

  it("prints a refused trigger as message then hint and exits 1", async () => {
    const test = cli();
    const code = await runMain(["node", "agn", "schedule", "add", "daily"], test.ctx);
    expect(code).toBe(1);
    expect(test.err).toEqual([
      "agn: a schedule needs a trigger",
      "  hint: Pass exactly one of --daily HH:MM, --every <N>m|<N>h or --watch <folder>.",
    ]);
  });

  it("prints the daemon's refusal as message then hint and exits 1", async () => {
    const hint = "Pick a folder outside ~/.agnostic.";
    const message =
      "watch folder /home/.agnostic is inside /home/.agnostic, which agn writes to itself";
    const test = cli({
      addSchedule: () =>
        Promise.reject(
          new DaemonApiError(message, { code: "schedule-watch-path-invalid", status: 400, hint }),
        ),
    });
    const argv = ["node", "agn", "schedule", "add", "daily", "--watch", "/home/.agnostic"];
    expect(await runMain(argv, test.ctx)).toBe(1);
    expect(test.err).toEqual([`agn: ${message}`, `  hint: ${hint}`]);
    expect(test.out).toEqual([]);
  });

  it("prints the response with --json", async () => {
    const test = cli();
    test.ctx.json = true;
    await test.parse(["add", "daily", "--daily", "08:30"]);
    const trigger = { kind: "daily" as const, time: "08:30", weekdays: WeekdaySchema.options };
    expect(JSON.parse(test.out.join("\n"))).toEqual({ schedule: row({ trigger }) });
  });
});

describe("agn schedule list", () => {
  it("prints the table with next, last and state", async () => {
    const schedules = [
      row({ lastRunAt: "2026-12-10T10:00:00.000Z" }),
      row({ id: "s5m2k8pqrs", enabled: false, nextRunAt: null }),
      row({
        id: "s6p2k8mqrs",
        bot: "inbox",
        trigger: { kind: "watch", path: "/m/inbox", quietMs: 30_000, gapMs: 300_000 },
        nextRunAt: null,
        problem: "watch path missing",
      }),
    ];
    const test = cli({ listSchedules: () => Promise.resolve({ schedules }) });
    await test.parse(["list"]);
    expect(test.out).toEqual([
      "id          bot    trigger         next              last              state",
      "s4k8m2pqrs  daily  every 1h        2026-12-10 11:00  2026-12-10 10:00  on",
      "s5m2k8pqrs  daily  every 1h        -                 -                 paused",
      "s6p2k8mqrs  inbox  watch /m/inbox  -                 -                 problem: watch path missing",
    ]);
  });

  it("says how to add one when there are none", async () => {
    const test = cli({ listSchedules: () => Promise.resolve({ schedules: [] }) });
    await test.parse(["list"]);
    expect(test.out).toEqual(["no schedules; run agn schedule add <bot> --daily 08:30"]);
  });

  it("prints the response with --json", async () => {
    const test = cli({ listSchedules: () => Promise.resolve({ schedules: [row()] }) });
    test.ctx.json = true;
    await test.parse(["list"]);
    expect(JSON.parse(test.out.join("\n"))).toEqual({ schedules: [row()] });
  });
});

describe("agn schedule pause, resume, remove, run-now", () => {
  const client: Partial<DaemonClient> = {
    pauseSchedule: () => Promise.resolve({ schedule: row({ enabled: false, nextRunAt: null }) }),
    resumeSchedule: () => Promise.resolve({ schedule: row() }),
    removeSchedule: () => Promise.resolve({ schedule: row() }),
    runSchedule: () => Promise.resolve({ schedule: row(), task: run, attach: null }),
  };

  it("prints one line per change, and the next run on resume", async () => {
    const test = cli(client);
    await test.parse(["pause", "s4k8"]);
    await test.parse(["resume", "s4k8"]);
    await test.parse(["remove", "s4k8"]);
    expect(test.out).toEqual([
      "paused s4k8m2pqrs",
      "resumed s4k8m2pqrs",
      "next:     2026-12-10 11:00",
      "removed s4k8m2pqrs",
    ]);
  });

  it("prints the lines agn bot run prints for run-now", async () => {
    const test = cli(client);
    await test.parse(["run-now", "s4k8"]);
    expect(test.out).toEqual([
      `started ${run.id} ${run.title}`,
      `run:      ${PATHS.runs}/${run.id}`,
      `result:   agn status ${run.id}; result.md in the run directory`,
    ]);
  });

  it.each(["pause", "resume", "remove", "run-now"])(
    "prints the response of %s with --json",
    async (form) => {
      const test = cli(client);
      test.ctx.json = true;
      await test.parse([form, "s4k8"]);
      expect(JSON.parse(test.out.join("\n"))).toHaveProperty("schedule.id", "s4k8m2pqrs");
    },
  );

  it("prints an unknown id as message then hint and exits 1", async () => {
    const hint = "Run agn schedule list to see the ids.";
    const test = cli({
      pauseSchedule: () =>
        Promise.reject(
          new DaemonApiError("no schedule s9", { code: "schedule-not-found", status: 404, hint }),
        ),
    });
    expect(await runMain(["node", "agn", "schedule", "pause", "s9"], test.ctx)).toBe(1);
    expect(test.err).toEqual(["agn: no schedule s9", `  hint: ${hint}`]);
  });
});
