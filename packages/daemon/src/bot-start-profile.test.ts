import { join } from "node:path";
import type { ApiErrorBody, Task } from "@agnostic/core";
import { headlessRunTargets } from "@agnostic/registry";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cheapestSubscription } from "./spec-writer.js";
import { type BotFixture, createBotDaemon } from "./test-bot.js";
import { fixtureCatalog, fixtureProfile } from "./test-detection.js";

let fx: BotFixture;

afterEach(() => fx.close());

const RECOMMENDED = "---\nprofile: recommended\n---\nSay hello.\n";

// Priced in the fixture catalog: haiku 9, gpt-6-mini 18, fable 90.
const PI_HAIKU = fixtureProfile("claude-haiku-5", { harness: "pi" });
const CODEX_MINI = fixtureProfile("gpt-6-mini", { harness: "codex" });
const FABLE = fixtureProfile("fable");

async function homeRun(opts: Parameters<typeof createBotDaemon>[0]) {
  fx = await createBotDaemon(opts);
  await fx.writeBot("daily", RECOMMENDED);
  return fx.run("daily");
}

describe("profile: recommended on a home run", () => {
  beforeAll(async () => {
    // The setup is only a test of the filter if Pi would win without it.
    const catalog = await fixtureCatalog();
    const pick = cheapestSubscription([PI_HAIKU, CODEX_MINI, FABLE], catalog, () => true);
    expect(pick?.profile.harness).toBe("pi");
  });

  it("takes the cheapest subscription profile whose row has a one-shot form", async () => {
    const response = await homeRun({ profiles: [PI_HAIKU, FABLE, CODEX_MINI] });
    expect(response.status).toBe(201);
    const { task } = (await response.json()) as { task: Task };
    expect(task.profileId).toBe("codex:gpt-6-mini:native");
    expect(headlessRunTargets()).not.toContain("pi");
    expect(task.recommendation).toBeUndefined();
    await fx.settled(task.id);
  });

  it("falls to the next cheapest when the cheapest has no one-shot form", async () => {
    const response = await homeRun({ profiles: [PI_HAIKU, FABLE] });
    const { task } = (await response.json()) as { task: Task };
    expect(task.profileId).toBe("claude-code:fable:native");
    await fx.settled(task.id, "done");
  });

  it("ignores spec_writer in config.yaml", async () => {
    const response = await homeRun({
      profiles: [FABLE, CODEX_MINI],
      config: "spec_writer: claude-code:fable:native\n",
    });
    const { task } = (await response.json()) as { task: Task };
    expect(task.profileId).toBe("codex:gpt-6-mini:native");
    await fx.settled(task.id);
  });

  it("answers headless-run-unsupported, with the hint to set profile, when none is eligible", async () => {
    const response = await homeRun({
      profiles: [PI_HAIKU, fixtureProfile("fable", { billing: "api-key" })],
    });
    expect(response.status).toBe(409);
    const { error } = (await response.json()) as ApiErrorBody;
    expect(error.code).toBe("headless-run-unsupported");
    expect(error.hint).toContain("Set profile");
    expect(fx.daemon.ledger.tasks.list({ bot: "daily" })).toEqual([]);
  });

  it("names the available per-token profiles that can run unattended in the hint", async () => {
    const credits = fixtureProfile("fable", { billing: "credits" });
    const response = await homeRun({ profiles: [PI_HAIKU, credits] });
    expect(response.status).toBe(409);
    const { error } = (await response.json()) as ApiErrorBody;
    expect(error.code).toBe("headless-run-unsupported");
    const file = join(fx.memory, "bots", "daily.md");
    expect(error.hint).toBe(
      `Set profile in ${file} to one of ${credits.id}; each can run unattended but bills per token.`,
    );
  });
});

describe("profile: recommended on a repo run", () => {
  it("runs on what the recommender picks, as agn run does, and records the recommendation", async () => {
    fx = await createBotDaemon({ profiles: [fixtureProfile(null), FABLE] });
    await fx.writeBot("daily", RECOMMENDED);
    const repo = await fx.daemon.addRepo();
    const task = await fx.started("daily", { repo: repo.id, prompt: "fix the typo in the readme" });
    const stored = fx.daemon.ledger.tasks.get(task.id);
    expect(stored?.recommendation).toBeDefined();
    expect(task.profileId).toBe(stored?.recommendation?.recommended.profileId);
    const kinds = fx.daemon.ledger.events.after(0).map((event) => event.kind);
    expect(kinds).toContain("recommendation.made");
    await fx.settled(task.id);
  });

  it("is refused, naming the hint, when the pick has no one-shot form", async () => {
    fx = await createBotDaemon({ profiles: [PI_HAIKU] });
    await fx.writeBot("daily", RECOMMENDED);
    const repo = await fx.daemon.addRepo();
    const response = await fx.run("daily", { repo: repo.id });
    expect(response.status).toBe(409);
    expect(((await response.json()) as ApiErrorBody).error.code).toBe("headless-run-unsupported");
  });
});
