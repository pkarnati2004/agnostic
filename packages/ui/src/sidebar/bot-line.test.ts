import type { ScheduleRow } from "@agnostic/core";
import { describe, expect, it } from "vitest";
import { bot } from "../settings/connection-fixture";
import { botSecondLine } from "./bot-line";

function schedule(over: Partial<ScheduleRow>): ScheduleRow {
  return {
    id: "sch1",
    bot: "daily",
    trigger: { kind: "every", everyMs: 3_600_000 },
    enabled: true,
    catchUp: false,
    repoId: null,
    prompt: null,
    lastRunAt: null,
    lastTaskId: null,
    nextRunAt: null,
    createdAt: "2026-12-10T08:00:00.000Z",
    updatedAt: "2026-12-10T08:00:00.000Z",
    problem: null,
    ...over,
  };
}

const DAILY = schedule({
  id: "sch0",
  trigger: {
    kind: "daily",
    time: "08:30",
    weekdays: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
  },
});
const HOURLY = schedule({});

describe("botSecondLine", () => {
  it("says the problem first, in the failed tone", () => {
    const line = botSecondLine({ ...bot("daily", []), problem: "front matter is not valid" }, []);
    expect(line).toEqual({ text: "front matter is not valid", mono: false, tone: "failed" });
  });

  it("counts the open runs next", () => {
    expect(botSecondLine({ ...bot("daily", []), openRuns: 1 }, [DAILY]).text).toBe("1 running");
  });

  it("names the enabled schedules' triggers, and only this bot's", () => {
    const paused = schedule({ id: "sch2", enabled: false });
    const other = schedule({ id: "sch3", bot: "triage" });
    const line = botSecondLine(bot("daily", []), [DAILY, HOURLY, paused, other]);
    expect(line.text).toBe("daily 08:30, every 1h");
  });

  it("falls back to the profile", () => {
    expect(botSecondLine(bot("daily", []), [])).toEqual({
      text: "recommended",
      mono: true,
      tone: "muted",
    });
  });
});
