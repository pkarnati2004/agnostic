import {
  AddScheduleRequestSchema,
  type ScheduleResponse,
  type SchedulesResponse,
} from "@agnostic/core";
import { Hono } from "hono";
import type { DaemonContext } from "../app.js";
import { requestInvalid } from "../error.js";
import { requestBody } from "../request-body.js";
import { resolveScheduleId } from "../resolve-id.js";
import { runScheduleNow } from "../schedule-fire.js";
import {
  addSchedule,
  removeSchedule,
  scheduleRow,
  scheduleRows,
  setScheduleEnabled,
} from "../schedules.js";

/** Pick 11. `:id` is an id or a prefix of one (ADR 004); pause and resume of a row already so change nothing. */
export function scheduleRoutes(ctx: DaemonContext): Hono {
  const resolve = (ref: string) => resolveScheduleId(ctx.ledger, ref);
  const answer = (schedule: ScheduleResponse["schedule"]): ScheduleResponse => ({ schedule });
  return new Hono()
    .get("/schedules", async (c) => {
      const body: SchedulesResponse = { schedules: await scheduleRows(ctx) };
      return c.json(body);
    })
    .post("/schedules", async (c) => {
      const parsed = AddScheduleRequestSchema.safeParse(await requestBody(c.req.raw));
      if (!parsed.success) {
        throw requestInvalid(parsed.error);
      }
      return c.json(answer(await addSchedule(ctx, parsed.data)), 201);
    })
    .get("/schedules/:id", async (c) =>
      c.json(answer(await scheduleRow(ctx, resolve(c.req.param("id"))))),
    )
    .delete("/schedules/:id", async (c) =>
      c.json(answer(await removeSchedule(ctx, resolve(c.req.param("id")).id))),
    )
    .post("/schedules/:id/pause", async (c) =>
      c.json(answer(await setScheduleEnabled(ctx, resolve(c.req.param("id")).id, false))),
    )
    .post("/schedules/:id/resume", async (c) =>
      c.json(answer(await setScheduleEnabled(ctx, resolve(c.req.param("id")).id, true))),
    )
    .post("/schedules/:id/run", async (c) =>
      c.json(await runScheduleNow(ctx, resolve(c.req.param("id"))), 201),
    );
}
