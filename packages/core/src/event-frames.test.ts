import { describe, expect, it } from "vitest";
import type { Event } from "./event.js";
import { readFrames } from "./event-frames.js";

function statusEvent(id: number): Event {
  return {
    id,
    ts: "2026-09-14T10:00:00.000Z",
    taskId: "task1",
    kind: "task.status",
    payload: { from: "running", to: "waiting" },
  };
}

function frame(event: Event, terminator = "\n\n"): string {
  return `id: ${event.id}\nevent: ${event.kind}\ndata: ${JSON.stringify(event)}${terminator}`;
}

function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) {
          controller.enqueue(encoder.encode(chunk));
        }
        controller.close();
      },
    }),
    { status: 200, headers: { "content-type": "text/event-stream" } },
  );
}

async function collect(response: Response): Promise<Event[]> {
  const events: Event[] = [];
  for await (const event of readFrames(response)) {
    events.push(event);
  }
  return events;
}

describe("readFrames", () => {
  it("reads two frames from one chunk", async () => {
    const body = frame(statusEvent(1)) + frame(statusEvent(2));
    expect((await collect(sseResponse([body]))).map((event) => event.id)).toEqual([1, 2]);
  });

  it("reads a frame split across chunks", async () => {
    const body = frame(statusEvent(7));
    const cut = body.length - 5;
    const events = await collect(sseResponse([body.slice(0, cut), body.slice(cut)]));
    expect(events).toEqual([statusEvent(7)]);
  });

  it("skips comments and retry lines", async () => {
    const body = `: ping\n\nretry: 1000\n\n${frame(statusEvent(3))}`;
    expect((await collect(sseResponse([body]))).map((event) => event.id)).toEqual([3]);
  });

  it("reads CRLF frames", async () => {
    const event = statusEvent(4);
    const body = `id: 4\r\ndata: ${JSON.stringify(event)}\r\n\r\n`;
    expect(await collect(sseResponse([body]))).toEqual([event]);
  });

  it("joins a data field split over several lines", async () => {
    const event = statusEvent(6);
    const json = JSON.stringify(event);
    // Split right after a comma: the rejoined newline sits where JSON treats whitespace as
    // insignificant, so the two `data:` lines still parse as one object.
    const cut = json.indexOf(",") + 1;
    const body = `id: 6\ndata: ${json.slice(0, cut)}\ndata: ${json.slice(cut)}\n\n`;
    expect(await collect(sseResponse([body]))).toEqual([event]);
  });

  it("skips a frame whose data is not an event", async () => {
    const body = `data: {"id":"nope"}\n\n${frame(statusEvent(5))}`;
    expect((await collect(sseResponse([body]))).map((event) => event.id)).toEqual([5]);
  });
});
