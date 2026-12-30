import { RecommendRequestSchema, type RecommendResponse } from "@agnostic/core";
import { recommend } from "@agnostic/recommender";
import { Hono } from "hono";
import type { DaemonContext } from "../app.js";
import { requestInvalid } from "../error.js";
import { buildRecommendInput } from "../recommend-input.js";
import { resolveRepoId } from "../resolve-id.js";

/**
 * The pick for a prompt, with nothing started. The event is recorded here too, so that a user who
 * asks and then changes their mind leaves the same trail as one who runs straight away. `dryRun`
 * is for a caller that asks as the user types: it answers without leaving that trail.
 */
export function recommendRoutes(ctx: DaemonContext): Hono {
  return new Hono().post("/recommend", async (c) => {
    const parsed = RecommendRequestSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      throw requestInvalid(parsed.error);
    }
    return c.json(await computeRecommend(ctx, parsed.data));
  });
}

export async function computeRecommend(
  ctx: DaemonContext,
  data: {
    repoId: string;
    prompt: string;
    intent?: "implement" | "debug" | "refactor" | "review" | "research" | "ui" | "general";
    subscriptionsOnly?: boolean;
    dryRun?: boolean;
  },
): Promise<RecommendResponse> {
  const { repoId, prompt, intent, subscriptionsOnly, dryRun } = data;
  const repo = resolveRepoId(ctx.ledger, repoId);
  const input = await buildRecommendInput(ctx, repo, prompt, {
    ...(intent === undefined ? {} : { intent }),
    ...(subscriptionsOnly === undefined ? {} : { subscriptionsOnly }),
  });
  const recommendation = recommend(input);
  if (dryRun !== true) {
    ctx.ledger.events.append({
      ts: new Date().toISOString(),
      repoId: repo.id,
      kind: "recommendation.made",
      payload: { recommendation, chosenProfileId: recommendation.recommended.profileId },
    });
  }
  return { recommendation };
}
