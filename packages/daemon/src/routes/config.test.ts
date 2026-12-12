import { readFile, writeFile } from "node:fs/promises";
import type { ApiErrorBody, ConfigResponse } from "@agnostic/core";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createTestDaemon, type TestDaemon } from "../test-daemon.js";

let daemon: TestDaemon;

beforeEach(async () => {
  daemon = await createTestDaemon();
});

afterEach(() => daemon.close());

function patch(body: string): Promise<Response> {
  return daemon.request("/config", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body,
  });
}

async function read(response: Response): Promise<ConfigResponse> {
  return (await response.json()) as ConfigResponse;
}

it("answers the whole config and the path of the file it came from", async () => {
  const response = await daemon.request("/config");
  expect(response.status).toBe(200);
  const body = await read(response);
  expect(body.file).toBe(daemon.paths.config);
  expect(body.config).toMatchObject({
    port: null,
    plans: {},
    editor: null,
    catalogCheck: true,
    specWriter: null,
    budget: { dailyUsd: null, weeklyUsd: null },
    hooks: { claudeStatusline: "user" },
    appearance: { theme: "rosewood", mode: "system" },
    terminal: { font: null, size: 13 },
    memory: { path: null },
    notifications: { queue: false },
  });
});

it("writes what the patch names and answers the file as it now reads", async () => {
  const written = await patch('{"appearance":{"theme":"ink"},"terminal":{"size":14}}');
  expect(written.status).toBe(200);
  expect((await read(written)).config).toMatchObject({
    appearance: { theme: "ink", mode: "system" },
    terminal: { font: null, size: 14 },
  });
  expect(await readFile(daemon.paths.config, "utf8")).toContain("theme: ink");
  expect((await read(await daemon.request("/config"))).config).toMatchObject({
    appearance: { theme: "ink" },
    terminal: { size: 14 },
  });
});

it("keeps the keys a later patch does not name", async () => {
  await patch('{"appearance":{"theme":"ink"}}');
  await patch('{"editor":"cursor"}');
  expect((await read(await daemon.request("/config"))).config).toMatchObject({
    appearance: { theme: "ink" },
    editor: "cursor",
  });
});

it("round-trips the stale window and the spec default", async () => {
  const answered = await read(await patch('{"catalogStaleDays":3,"specFirst":true}'));
  expect(answered.config).toMatchObject({ catalogStaleDays: 3, specFirst: true });
  expect(await readFile(daemon.paths.config, "utf8")).toContain("catalog_stale_days: 3");
  const again = await read(await daemon.request("/config"));
  expect(again.config).toMatchObject({ catalogStaleDays: 3, specFirst: true });
});

it("refuses a stale window no notice could use", async () => {
  const response = await patch('{"catalogStaleDays":0}');
  expect(response.status).toBe(400);
});

it("takes the window's boundaries and refuses one day past either end, with the file untouched", async () => {
  const oneDay = await patch('{"catalogStaleDays":1}');
  expect(oneDay.status).toBe(200);
  expect((await read(oneDay)).config).toMatchObject({ catalogStaleDays: 1 });

  const aYear = await patch('{"catalogStaleDays":365}');
  expect(aYear.status).toBe(200);
  expect((await read(aYear)).config).toMatchObject({ catalogStaleDays: 365 });

  const before = await readFile(daemon.paths.config, "utf8");
  const tooLow = await patch('{"catalogStaleDays":0}');
  expect(tooLow.status).toBe(400);
  const tooHigh = await patch('{"catalogStaleDays":366}');
  expect(tooHigh.status).toBe(400);
  expect(await readFile(daemon.paths.config, "utf8")).toBe(before);
});

it("refuses a key nothing reads and a body that is not json", async () => {
  const unknown = await patch('{"theme":"x"}');
  expect(unknown.status).toBe(400);
  expect(((await unknown.json()) as ApiErrorBody).error.code).toBe("request-invalid");

  const malformed = await patch("not json");
  expect(malformed.status).toBe(400);
  expect(((await malformed.json()) as ApiErrorBody).error.code).toBe("request-invalid");
});

it("leaves the file as it was when the patch is refused, at the top level and inside a section", async () => {
  await writeFile(daemon.paths.config, "editor: cursor\nappearance:\n  theme: ink\n");
  const before = await readFile(daemon.paths.config, "utf8");

  const unknownTop = await patch('{"theme":"x"}');
  expect(unknownTop.status).toBe(400);
  expect(await readFile(daemon.paths.config, "utf8")).toBe(before);

  const unknownNested = await patch('{"appearance":{"colour":"ink"}}');
  expect(unknownNested.status).toBe(400);
  expect(await readFile(daemon.paths.config, "utf8")).toBe(before);
});

it("takes an empty body as a request for nothing, and still answers the file", async () => {
  const response = await patch("{}");
  expect(response.status).toBe(200);
  expect((await read(response)).file).toBe(daemon.paths.config);
});

it("answers 400 for a config.yaml that fails its own schema, not 500", async () => {
  await writeFile(daemon.paths.config, "appearance:\n  theme: midnight\n");
  const response = await daemon.request("/config");
  expect(response.status).toBe(400);
  expect(((await response.json()) as ApiErrorBody).error.code).toBe("ag-file-invalid");
});

it("refuses a relative memory path, and a null removes the key and keeps every other one", async () => {
  const relative = await patch('{"memory":{"path":"relative/x"}}');
  expect(relative.status).toBe(400);
  expect(((await relative.json()) as ApiErrorBody).error.code).toBe("request-invalid");

  await patch('{"editor":"cursor","memory":{"path":"/Users/me/notes"}}');
  expect(await readFile(daemon.paths.config, "utf8")).toContain("path: /Users/me/notes");
  const cleared = await read(await patch('{"memory":{"path":null}}'));
  expect(cleared.config).toMatchObject({ editor: "cursor", memory: { path: null } });
  const file = await readFile(daemon.paths.config, "utf8");
  expect(file).not.toContain("memory");
  expect(file).toContain("editor: cursor");
});

it("writes the queue notification switch when on and removes the key when it goes off", async () => {
  await writeFile(daemon.paths.config, "editor: cursor\n");
  const before = (await read(await daemon.request("/config"))).config;
  expect(before.notifications).toEqual({ queue: false });

  const on = await patch('{"notifications":{"queue":true}}');
  expect(on.status).toBe(200);
  expect((await read(on)).config).toMatchObject({ notifications: { queue: true } });
  expect(await readFile(daemon.paths.config, "utf8")).toContain("notifications:\n  queue: true\n");
  expect((await read(await daemon.request("/config"))).config.notifications).toEqual({
    queue: true,
  });

  const off = await patch('{"notifications":{"queue":false}}');
  expect((await read(off)).config.notifications).toEqual({ queue: false });
  const file = await readFile(daemon.paths.config, "utf8");
  expect(file).not.toContain("notifications");
  expect(file).toContain("editor: cursor");
});

it("leaves the file as it was for an empty notifications patch", async () => {
  await writeFile(daemon.paths.config, "editor: cursor\nnotifications:\n  queue: true\n");
  const first = await patch('{"notifications":{}}');
  expect(first.status).toBe(200);
  expect((await read(first)).config.notifications).toEqual({ queue: true });
  const once = await readFile(daemon.paths.config, "utf8");
  expect(once).toContain("notifications:\n  queue: true\n");
  await patch('{"notifications":{}}');
  expect(await readFile(daemon.paths.config, "utf8")).toBe(once);
});

it("refuses a notification key nothing reads", async () => {
  const response = await patch('{"notifications":{"done":true}}');
  expect(response.status).toBe(400);
  expect(((await response.json()) as ApiErrorBody).error.code).toBe("request-invalid");
});

it("refuses the request without the token", async () => {
  const response = await daemon.app.request("/config");
  expect(response.status).toBe(401);
});
