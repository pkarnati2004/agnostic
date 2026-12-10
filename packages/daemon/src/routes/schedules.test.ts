import type { Schedule, ScheduleResponse, SchedulesResponse } from "@agnostic/core";
import type { Ledger } from "@agnostic/ledger";
import { afterEach, describe, expect, it } from "vitest";
import {
  createScheduleDaemon,
  EVERY_MINUTE,
  MINUTE,
  type ScheduleFixture,
  START,
} from "../test-schedule.js";

let fx: ScheduleFixture;

afterEach(() => fx.close());

const EVERY_DAY = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

async function codeOf(
  response: Response,
): Promise<{ status: number; code: string; message: string }> {
  const { error } = (await response.json()) as { error: { code: string; message: string } };
  return { status: response.status, code: error.code, message: error.message };
}

/** Two rows whose ids share their first nine characters. */
function twins(ledger: Ledger): void {
  for (const id of ["abcdefghi2", "abcdefghi3"]) {
    const row: Omit<Schedule, "lastRunAt" | "lastTaskId"> = {
      id,
      bot: "daily",
      trigger: EVERY_MINUTE,
      enabled: false,
      catchUp: false,
      repoId: null,
      prompt: null,
      nextRunAt: null,
      createdAt: START.toISOString(),
      updatedAt: START.toISOString(),
    };
    ledger.schedules.insert(row);
  }
}

describe("GET /schedules", () => {
  it("lists every schedule with its problem", async () => {
    fx = await createScheduleDaemon();
    const added = await fx.added({ trigger: EVERY_MINUTE, prompt: "today only" });
    const response = await fx.daemon.request("/schedules");
    expect(response.status).toBe(200);
    const { schedules } = (await response.json()) as SchedulesResponse;
    expect(schedules).toEqual([{ ...added, problem: null }]);
    expect(schedules[0]?.prompt).toBe("today only");
  });

  it("answers one schedule by id or by a prefix, and two matches are ambiguous", async () => {
    fx = await createScheduleDaemon({ seed: twins });
    const one = await fx.daemon.request("/schedules/abcdefghi2");
    expect(((await one.json()) as ScheduleResponse).schedule.id).toBe("abcdefghi2");
    const ambiguous = await codeOf(await fx.daemon.request("/schedules/abcdef"));
    expect(ambiguous).toMatchObject({ status: 400, code: "ambiguous-id" });
    const added = await fx.added({ trigger: EVERY_MINUTE });
    const byPrefix = await fx.daemon.request(`/schedules/${added.id.slice(0, 6)}`);
    expect(((await byPrefix.json()) as ScheduleResponse).schedule.id).toBe(added.id);
    const unknown = await codeOf(await fx.daemon.request("/schedules/zzzzzzzzzz"));
    expect(unknown).toMatchObject({ status: 404, code: "schedule-not-found" });
  });
});

describe("POST /schedules", () => {
  it("answers 201 with a daily row whose next slot is in the future", async () => {
    fx = await createScheduleDaemon();
    const response = await fx.add({
      trigger: { kind: "daily", time: "08:30", weekdays: ["mon"] },
      catchUp: true,
    });
    expect(response.status).toBe(201);
    const { schedule } = (await response.json()) as ScheduleResponse;
    expect(schedule).toMatchObject({ catchUp: true, enabled: true, repoId: null, prompt: null });
    expect(Date.parse(schedule.nextRunAt ?? "")).toBeGreaterThan(START.getTime());
    expect(new Date(schedule.nextRunAt ?? "").getDay()).toBe(1);
  });

  it("refuses a bot with no file, 404 bot-not-found", async () => {
    fx = await createScheduleDaemon();
    const refused = await codeOf(await fx.add({ bot: "nobody", trigger: EVERY_MINUTE }));
    expect(refused).toMatchObject({ status: 404, code: "bot-not-found" });
  });

  it("refuses with no memory folder, 409 memory-not-set", async () => {
    fx = await createScheduleDaemon({ memory: false });
    const refused = await codeOf(await fx.add({ trigger: EVERY_MINUTE }));
    expect(refused).toMatchObject({ status: 409, code: "memory-not-set" });
  });

  it("refuses the home repo, 409 repo-home", async () => {
    fx = await createScheduleDaemon();
    const run = await fx.started("daily");
    await fx.settled(run.id, "done");
    const refused = await codeOf(await fx.add({ trigger: EVERY_MINUTE, repo: run.repoId }));
    expect(refused).toMatchObject({ status: 409, code: "repo-home" });
  });

  it("refuses a repo outside the bot's repos, 403 bot-repo-denied", async () => {
    fx = await createScheduleDaemon();
    const allowed = await fx.daemon.addRepo();
    const other = await fx.daemon.addRepo();
    await fx.writeBot("daily", `---\nprofile: claude-code\nrepos: [${allowed.id}]\n---\nGo.\n`);
    const refused = await codeOf(await fx.add({ trigger: EVERY_MINUTE, repo: other.id }));
    expect(refused).toMatchObject({ status: 403, code: "bot-repo-denied" });
    expect((await fx.add({ trigger: EVERY_MINUTE, repo: allowed.id })).status).toBe(201);
  });

  it("refuses catchUp on an every trigger, naming catchUp", async () => {
    fx = await createScheduleDaemon();
    const refused = await codeOf(await fx.add({ trigger: EVERY_MINUTE, catchUp: true }));
    expect(refused).toMatchObject({ status: 400, code: "schedule-trigger-invalid" });
    expect(refused.message).toContain("catchUp");
  });

  it("accepts a watch trigger on a folder outside agn's home, with no next slot", async () => {
    fx = await createScheduleDaemon();
    const watch = { kind: "watch", path: fx.memory, quietMs: 30_000, gapMs: 300_000 };
    const response = await fx.add({ trigger: watch });
    expect(response.status).toBe(201);
    const { schedule } = (await response.json()) as ScheduleResponse;
    expect(schedule).toMatchObject({ trigger: watch, nextRunAt: null, problem: null });
  });

  it("refuses a body that does not parse, 400 request-invalid", async () => {
    fx = await createScheduleDaemon();
    const refused = await codeOf(await fx.add({ trigger: { kind: "every", everyMs: 1_000 } }));
    expect(refused).toMatchObject({ status: 400, code: "request-invalid" });
    const daily = { kind: "daily", time: "8:30", weekdays: EVERY_DAY };
    expect((await codeOf(await fx.add({ trigger: daily }))).code).toBe("request-invalid");
  });
});

describe("pause, resume and delete", () => {
  it("pause and resume are idempotent: a second call writes no event", async () => {
    fx = await createScheduleDaemon();
    const { id } = await fx.added({ trigger: EVERY_MINUTE });
    for (const _ of [1, 2]) {
      const response = await fx.post(`/schedules/${id}/pause`);
      expect(response.status).toBe(200);
      expect(((await response.json()) as ScheduleResponse).schedule.enabled).toBe(false);
    }
    expect(fx.events("schedule.paused")).toHaveLength(1);
    await fx.clock.advance(MINUTE);
    for (const _ of [1, 2]) {
      const response = await fx.post(`/schedules/${id}/resume`);
      expect(((await response.json()) as ScheduleResponse).schedule).toMatchObject({
        enabled: true,
        nextRunAt: new Date(START.getTime() + 2 * MINUTE).toISOString(),
      });
    }
    expect(fx.events("schedule.resumed")).toHaveLength(1);
  });

  it("delete answers the removed row, and a second delete is 404", async () => {
    fx = await createScheduleDaemon();
    const { id } = await fx.added({ trigger: EVERY_MINUTE });
    const removed = await fx.post(`/schedules/${id}`, "DELETE");
    expect(((await removed.json()) as ScheduleResponse).schedule.id).toBe(id);
    expect(fx.events("schedule.removed")).toHaveLength(1);
    const again = await codeOf(await fx.post(`/schedules/${id}`, "DELETE"));
    expect(again).toMatchObject({ status: 404, code: "schedule-not-found" });
  });
});
