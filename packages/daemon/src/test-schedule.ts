import type {
  Event,
  EventKind,
  ScheduleResponse,
  SchedulesResponse,
  Task,
  Trigger,
} from "@agnostic/core";
import { isKind } from "@agnostic/core";
import { type BotDaemonOptions, type BotFixture, createBotDaemon } from "./test-bot.js";
import { type FakeClock, fakeClock } from "./test-clock.js";
import { waitFor } from "./test-daemon.js";

// Not part of the package's exports: a bot daemon whose scheduler runs on a clock the test moves.
export const START = new Date("2026-12-08T12:00:00.000Z");
export const MINUTE = 60_000;
export const EVERY_MINUTE: Trigger = { kind: "every", everyMs: MINUTE };
const DAILY_BOT = "---\nprofile: claude-code\n---\nRead the inbox.\n";

export type ScheduleFixture = BotFixture & {
  clock: FakeClock;
  /** Posts `/schedules`; `bot` is `daily` unless the body says otherwise. */
  add(body: Record<string, unknown>): Promise<Response>;
  /** Posts a schedule that has to be accepted, and waits for the scheduler to arm a timer for it. */
  added(body: Record<string, unknown>): Promise<ScheduleResponse["schedule"]>;
  post(path: string, method?: string): Promise<Response>;
  rows(): Promise<SchedulesResponse["schedules"]>;
  events<K extends EventKind>(kind: K): Event<K>[];
  /** The runs of the bot `daily`, newest first. */
  runs(): Task[];
  armed(): Promise<void>;
};

export async function createScheduleDaemon(
  opts: BotDaemonOptions & { start?: Date } = {},
): Promise<ScheduleFixture> {
  const clock = fakeClock(opts.start ?? START);
  const fx = await createBotDaemon({ bots: { daily: DAILY_BOT }, ...opts, clock });
  const post: ScheduleFixture["post"] = (path, method = "POST") =>
    fx.daemon.request(path, { method });
  const add: ScheduleFixture["add"] = (body) =>
    fx.daemon.request("/schedules", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ bot: "daily", ...body }),
    });
  const armed = () => waitFor("the scheduler to arm a timer", () => clock.pending() > 0);
  return {
    ...fx,
    clock,
    add,
    post,
    armed,
    added: async (body) => {
      const response = await add(body);
      if (response.status !== 201) {
        throw new Error(`POST /schedules answered ${response.status}: ${await response.text()}`);
      }
      const { schedule } = (await response.json()) as ScheduleResponse;
      await armed();
      return schedule;
    },
    rows: async () =>
      ((await (await fx.daemon.request("/schedules")).json()) as SchedulesResponse).schedules,
    events: <K extends EventKind>(kind: K) =>
      fx.daemon.ledger.events
        .after(0, 10_000)
        .filter((event): event is Event<K> => isKind(event, kind)),
    runs: () => fx.daemon.ledger.tasks.list({ bot: "daily" }),
  };
}
