import { realpath, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { RunScheduleResponse } from "@agnostic/core";
import { afterEach, describe, expect, it } from "vitest";
import {
  createScheduleDaemon,
  EVERY_MINUTE,
  MINUTE,
  type ScheduleFixture,
  START,
} from "./test-schedule.js";

let fx: ScheduleFixture;

afterEach(() => fx.close());

const at = (ms: number) => new Date(START.getTime() + ms).toISOString();

describe("a fire while the bot has a run open", () => {
  it("is skipped naming the open run, still moves on, and fires again once it ends", async () => {
    fx = await createScheduleDaemon({ env: { BOT_SLEEP: "30" } });
    const schedule = await fx.added({ trigger: EVERY_MINUTE });
    await fx.clock.advance(MINUTE);
    const [open] = fx.runs();
    await fx.clock.advance(MINUTE);
    await fx.clock.advance(MINUTE);
    expect(fx.runs()).toHaveLength(1);
    const skips = fx.events("schedule.skipped");
    expect(skips).toHaveLength(2);
    expect(skips[0]?.payload).toMatchObject({ reason: "run-open", code: null, taskId: open?.id });
    expect(fx.daemon.ledger.schedules.get(schedule.id)?.nextRunAt).toBe(at(4 * MINUTE));

    await fx.post(`/tasks/${open?.id}/stop`);
    await fx.settled(open?.id ?? "", "stopped");
    await fx.clock.advance(MINUTE);
    expect(fx.runs()).toHaveLength(2);
    await fx.post(`/tasks/${fx.runs()[0]?.id}/stop`);
    await fx.settled(fx.runs()[0]?.id ?? "");
  });
});

describe("a fire the bot cannot take", () => {
  it("is skipped as bot-missing once the bot file is gone, and the row says so", async () => {
    fx = await createScheduleDaemon();
    await fx.added({ trigger: EVERY_MINUTE });
    await rm(join(fx.memory, "bots", "daily.md"));
    expect((await fx.rows())[0]?.problem).toBe("bot missing");
    await fx.clock.advance(MINUTE);
    const [skip] = fx.events("schedule.skipped");
    expect(skip?.payload).toMatchObject({ reason: "bot-missing", code: "bot-not-found" });
    expect(skip?.payload.message).toContain("no bot named daily");
    expect(fx.runs()).toHaveLength(0);
  });

  it("is skipped as bot-invalid when the file no longer parses", async () => {
    fx = await createScheduleDaemon();
    await fx.added({ trigger: EVERY_MINUTE });
    await fx.writeBot("daily", "---\nprofile: [\n---\n");
    await fx.clock.advance(MINUTE);
    expect(fx.events("schedule.skipped")[0]?.payload).toMatchObject({
      reason: "bot-invalid",
      code: "bot-file-invalid",
    });
    expect((await fx.rows())[0]?.problem).not.toBeNull();
  });

  it("is refused with repo-removed when its repo was removed, and the row says so", async () => {
    fx = await createScheduleDaemon();
    const repo = await fx.daemon.addRepo();
    await fx.added({ trigger: EVERY_MINUTE, repo: repo.id });
    fx.daemon.ledger.repos.update(repo.id, { status: "removed" });
    expect((await fx.rows())[0]?.problem).toBe("repo removed");
    await fx.clock.advance(MINUTE);
    expect(fx.events("schedule.skipped")[0]?.payload).toMatchObject({
      reason: "refused",
      code: "repo-removed",
    });
  });

  it("logs a fire that throws something that is not agn's, and keeps the loop going", async () => {
    fx = await createScheduleDaemon();
    await fx.added({ trigger: EVERY_MINUTE });
    // A file where the runs folder goes: the home repo's mkdir fails with a plain fs error.
    await rm(fx.daemon.paths.runs, { recursive: true, force: true });
    await writeFile(fx.daemon.paths.runs, "", "utf8");
    await fx.clock.advance(MINUTE);
    expect(fx.events("schedule.skipped")[0]?.payload).toMatchObject({
      reason: "refused",
      code: null,
    });
    expect(await fx.daemon.readLog()).toContain("schedule fire failed");
    expect(fx.clock.pending()).toBe(1);
  });
});

describe("a repo schedule", () => {
  it("fires a run in a worktree of the repo, with the bot's instructions", async () => {
    fx = await createScheduleDaemon();
    const repo = await fx.daemon.addRepo();
    await fx.added({ trigger: EVERY_MINUTE, repo: repo.id, prompt: "tidy the readme" });
    await fx.clock.advance(MINUTE);
    const [run] = fx.runs();
    expect(run?.repoId).toBe(repo.id);
    expect(run?.worktreePath).not.toBeNull();
    await fx.settled(run?.id ?? "", "done");
    const prompt = await fx.seen(run?.id ?? "", "prompt.txt");
    expect(prompt).toContain("## Instructions\n\nRead the inbox.");
    expect(prompt).toContain("## Spec\n\ntidy the readme");
    const worktree = await realpath(run?.worktreePath ?? "");
    expect(await fx.seen(run?.id ?? "", "env.txt")).toContain(`PWD=${worktree}`);
  });
});

describe("run-now", () => {
  it("starts a run of a paused schedule and leaves its next slot alone", async () => {
    fx = await createScheduleDaemon();
    const schedule = await fx.added({ trigger: EVERY_MINUTE });
    const running = await fx.post(`/schedules/${schedule.id}/run`);
    expect(running.status).toBe(201);
    const body = (await running.json()) as RunScheduleResponse;
    expect(body.attach).toBeNull();
    expect(body.task).toMatchObject({ origin: "bot", bot: "daily" });
    expect(body.schedule).toMatchObject({ lastTaskId: body.task.id, nextRunAt: at(MINUTE) });
    expect(fx.events("schedule.fired")[0]?.payload.via).toBe("run-now");
    await fx.settled(body.task.id, "done");

    await fx.post(`/schedules/${schedule.id}/pause`);
    const paused = (await (
      await fx.post(`/schedules/${schedule.id}/run`)
    ).json()) as RunScheduleResponse;
    expect(paused.schedule).toMatchObject({ enabled: false, nextRunAt: null });
    await fx.settled(paused.task.id, "done");
  });

  it("is refused with bot-max-running when the bot is at its limit", async () => {
    fx = await createScheduleDaemon({
      env: { BOT_SLEEP: "30" },
      bots: { daily: "---\nprofile: claude-code\nmaxRunning: 1\n---\nRead the inbox.\n" },
    });
    const schedule = await fx.added({ trigger: EVERY_MINUTE });
    const first = await fx.started("daily");
    const refused = await fx.post(`/schedules/${schedule.id}/run`);
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe(
      "bot-max-running",
    );
    await fx.post(`/tasks/${first.id}/stop`);
    await fx.settled(first.id, "stopped");
  });
});
