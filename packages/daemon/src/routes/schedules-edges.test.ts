import type { RunScheduleResponse, ScheduleResponse, SchedulesResponse } from "@agnostic/core";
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

async function errorOf(
  response: Response,
): Promise<{ status: number; code: string; text: string }> {
  const { error } = (await response.json()) as { error: { code: string; message: string } };
  return { status: response.status, code: error.code, text: error.message };
}

describe("GET /schedules order", () => {
  it("lists by creation time, whatever order the rows were written in", async () => {
    fx = await createScheduleDaemon({
      seed: (ledger) => {
        for (const [id, offset] of [
          ["bbbbbbbbbb", 2],
          ["cccccccccc", 3],
          ["aaaaaaaaaa", 1],
        ] as const) {
          const stamp = new Date(START.getTime() + offset * MINUTE).toISOString();
          ledger.schedules.insert({
            id,
            bot: "daily",
            trigger: EVERY_MINUTE,
            enabled: false,
            catchUp: false,
            repoId: null,
            prompt: null,
            nextRunAt: null,
            createdAt: stamp,
            updatedAt: stamp,
          });
        }
      },
    });
    const { schedules } = (await (
      await fx.daemon.request("/schedules")
    ).json()) as SchedulesResponse;
    expect(schedules.map((row) => row.id)).toEqual(["aaaaaaaaaa", "bbbbbbbbbb", "cccccccccc"]);
  });

  it("answers an empty list when there are none", async () => {
    fx = await createScheduleDaemon();
    expect(await fx.rows()).toEqual([]);
  });
});

describe("POST /schedules refusals", () => {
  it("says the watch trigger comes in the next chunk", async () => {
    fx = await createScheduleDaemon();
    const watch = { kind: "watch", path: fx.memory, quietMs: 30_000, gapMs: 300_000 };
    const refused = await errorOf(await fx.add({ trigger: watch }));
    expect(refused).toMatchObject({ status: 400, code: "schedule-trigger-invalid" });
    expect(refused.text).toContain("next chunk");
    expect(await fx.rows()).toEqual([]);
  });

  it("refuses catchUp with a watch trigger", async () => {
    fx = await createScheduleDaemon();
    const watch = { kind: "watch", path: fx.memory, quietMs: 30_000, gapMs: 300_000 };
    const refused = await errorOf(await fx.add({ trigger: watch, catchUp: true }));
    expect(refused.code).toBe("schedule-trigger-invalid");
  });

  it("refuses a bot name that is not a name, as a bad request", async () => {
    fx = await createScheduleDaemon();
    for (const bot of ["../daily", "Daily Bot", ""]) {
      const refused = await errorOf(await fx.add({ bot, trigger: EVERY_MINUTE }));
      expect(refused).toMatchObject({ status: 400, code: "request-invalid" });
    }
  });

  it("refuses a repo that was removed, with the code a fire would record", async () => {
    fx = await createScheduleDaemon();
    const repo = await fx.daemon.addRepo();
    fx.daemon.ledger.repos.update(repo.id, { status: "removed" });
    const refused = await errorOf(await fx.add({ trigger: EVERY_MINUTE, repo: repo.id }));
    expect(refused).toMatchObject({ status: 409, code: "repo-removed" });
    expect(await fx.rows()).toEqual([]);
  });

  it("refuses a repo that is closed, with the code a fire would record", async () => {
    fx = await createScheduleDaemon();
    const repo = await fx.daemon.addRepo();
    fx.daemon.ledger.repos.update(repo.id, { status: "archived" });
    const refused = await errorOf(await fx.add({ trigger: EVERY_MINUTE, repo: repo.id }));
    expect(refused).toMatchObject({ status: 409, code: "repo-closed" });
    expect(await fx.rows()).toEqual([]);
  });

  it("writes no row and no event for a refused request", async () => {
    fx = await createScheduleDaemon();
    await fx.add({ bot: "nobody", trigger: EVERY_MINUTE });
    await fx.add({ trigger: EVERY_MINUTE, catchUp: true });
    expect(await fx.rows()).toEqual([]);
    expect(fx.events("schedule.created")).toHaveLength(0);
  });
});

describe("a schedule whose repo is closed after the add", () => {
  it("lists the problem repo closed", async () => {
    fx = await createScheduleDaemon();
    const repo = await fx.daemon.addRepo();
    const { id } = await fx.added({ trigger: EVERY_MINUTE, repo: repo.id });
    fx.daemon.ledger.repos.update(repo.id, { status: "archived" });
    const rows = await fx.rows();
    expect(rows.find((row) => row.id === id)?.problem).toBe("repo closed");
  });
});

describe("a schedule named by a prefix of its id", () => {
  it("is paused, resumed, run and removed through the prefix", async () => {
    fx = await createScheduleDaemon();
    const { id } = await fx.added({ trigger: EVERY_MINUTE });
    const prefix = id.slice(0, 6);
    const paused = (await (await fx.post(`/schedules/${prefix}/pause`)).json()) as ScheduleResponse;
    expect(paused.schedule).toMatchObject({ id, enabled: false });
    const resumed = await fx.post(`/schedules/${prefix}/resume`);
    expect(((await resumed.json()) as ScheduleResponse).schedule.enabled).toBe(true);
    const ran = (await (await fx.post(`/schedules/${prefix}/run`)).json()) as RunScheduleResponse;
    expect(ran.schedule.id).toBe(id);
    await fx.settled(ran.task.id, "done");
    const removed = await fx.post(`/schedules/${prefix}`, "DELETE");
    expect(((await removed.json()) as ScheduleResponse).schedule.id).toBe(id);
  });

  it("answers 404 for an unknown id on every verb", async () => {
    fx = await createScheduleDaemon();
    for (const [path, method] of [
      ["/schedules/nope", "GET"],
      ["/schedules/nope/pause", "POST"],
      ["/schedules/nope/resume", "POST"],
      ["/schedules/nope/run", "POST"],
      ["/schedules/nope", "DELETE"],
    ] as const) {
      expect(await errorOf(await fx.post(path, method))).toMatchObject({
        status: 404,
        code: "schedule-not-found",
      });
    }
  });
});
