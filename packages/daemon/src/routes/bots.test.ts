import type { ApiErrorBody, RunBotResponse } from "@agnostic/core";
import { afterEach, describe, expect, it } from "vitest";
import { type BotFixture, createBotDaemon } from "../test-bot.js";

let fx: BotFixture;

afterEach(() => fx.close());

async function post(name: string, body: unknown): Promise<Response> {
  return fx.daemon.request(`/bots/${name}/run`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function refusal(response: Response): Promise<ApiErrorBody["error"]> {
  return ((await response.json()) as ApiErrorBody).error;
}

describe("POST /bots/:name/run", () => {
  it("answers 201 with the task, and no attach for an unattended run", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", "---\nprofile: claude-code\n---\nSay hello.\n");
    const response = await post("daily", {});
    expect(response.status).toBe(201);
    const body = (await response.json()) as RunBotResponse;
    expect(Object.keys(body).sort()).toEqual(["attach", "task"]);
    expect(body.attach).toBeNull();
    expect(body.task).toMatchObject({ origin: "bot", bot: "daily", status: "running" });
    await fx.settled(body.task.id, "done");
  });

  it("takes an empty body as no options", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", "---\nprofile: claude-code\n---\nSay hello.\n");
    const response = await fx.daemon.request("/bots/daily/run", { method: "POST" });
    expect(response.status).toBe(201);
    await fx.settled(((await response.json()) as RunBotResponse).task.id, "done");
  });

  it("answers 404 bot-not-found for a name with no file, with the hint to add one", async () => {
    fx = await createBotDaemon();
    const response = await post("nope", {});
    expect(response.status).toBe(404);
    const error = await refusal(response);
    expect(error.code).toBe("bot-not-found");
    expect(error.hint).toContain("agn bot add nope");
  });

  it("answers 400 for a body the schema refuses, and starts nothing", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", "---\nprofile: claude-code\n---\nSay hello.\n");
    const bodies: unknown[] = [
      { prompt: "" },
      { permissionMode: "root" },
      { attach: "yes" },
      { repo: "" },
      { unknown: true },
      "{not json",
    ];
    for (const body of bodies) {
      const response = await post("daily", body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect((await refusal(response)).code).toBe("request-invalid");
    }
    expect(fx.daemon.ledger.tasks.list({ bot: "daily" })).toEqual([]);
  });

  it("answers 400 request-invalid for a name that cannot be a bot's", async () => {
    fx = await createBotDaemon();
    const response = await post("-bad", {});
    expect(response.status).toBe(400);
    expect((await refusal(response)).code).toBe("request-invalid");
  });

  it("answers 400 bot-connection-unknown, naming the file and the connection", async () => {
    fx = await createBotDaemon();
    await fx.writeBot("daily", "---\nprofile: claude-code\nconnections: [linear]\n---\nGo.\n");
    const response = await post("daily", {});
    expect(response.status).toBe(400);
    const error = await refusal(response);
    expect(error.code).toBe("bot-connection-unknown");
    expect(error.message).toContain("daily.md");
    expect(error.message).toContain("linear");
    expect(fx.daemon.ledger.tasks.list({ bot: "daily" })).toEqual([]);
  });

  it("answers 409 memory-not-set with the hint when no folder is set", async () => {
    fx = await createBotDaemon({ memory: false });
    const response = await post("daily", {});
    expect(response.status).toBe(409);
    const error = await refusal(response);
    expect(error.code).toBe("memory-not-set");
    expect(error.hint).toContain("agn memory init");
  });

  it("asks for the token like every other route", async () => {
    fx = await createBotDaemon();
    const response = await fx.daemon.app.request("/bots/daily/run", { method: "POST" });
    expect(response.status).toBe(401);
  });
});
