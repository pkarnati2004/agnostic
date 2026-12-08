import { describe, expect, it } from "vitest";
import { EventSchema } from "./event.js";
import { readFrames } from "./event-frames.js";

const GOOD = {
  id: 4,
  ts: "2026-09-14T10:00:00.000Z",
  taskId: "mnpqrstuvw",
  kind: "task.status",
  payload: { from: "running", to: "waiting" },
};

async function read(value: unknown): Promise<unknown[]> {
  const body = `data: ${JSON.stringify(value)}\n\n`;
  const out: unknown[] = [];
  for await (const event of readFrames(new Response(body))) {
    out.push(event);
  }
  return out;
}

describe("a frame as an event", () => {
  it("passes a valid frame with the shape the daemon's schema gives it", async () => {
    expect(await read(GOOD)).toEqual([EventSchema.parse(GOOD)]);
  });

  it.each([
    ["a missing id", { ...GOOD, id: undefined }],
    ["a non-numeric id", { ...GOOD, id: "4" }],
    ["a fractional id", { ...GOOD, id: 4.5 }],
    ["a missing kind", { ...GOOD, kind: undefined }],
    ["a non-string kind", { ...GOOD, kind: 7 }],
    ["a missing ts", { ...GOOD, ts: undefined }],
    ["a non-string ts", { ...GOOD, ts: 1 }],
    ["a missing payload", { ...GOOD, payload: undefined }],
    ["a null payload", { ...GOOD, payload: null }],
    ["a non-object frame", "task.status"],
    ["a null frame", null],
  ])("skips %s", async (_name, value) => {
    expect(await read(value)).toEqual([]);
  });

  it("passes an unknown kind through, because the client checks the shape and not the kind", async () => {
    const odd = { ...GOOD, kind: "task.future" };
    expect(await read(odd)).toEqual([odd]);
  });
});
