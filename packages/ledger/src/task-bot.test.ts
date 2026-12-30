import { type Repo, type Task, TaskSchema } from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Ledger, openLedger } from "./ledger.js";

const home: Repo = {
  id: "h7k2m4pqrs",
  path: "/Users/dev/.agnostic/runs",
  kind: "home",
  name: "home",
  addedAt: "2026-12-10T11:00:00.000Z",
  status: "active",
};

const run: Task = {
  id: "b5ta2wxyzq",
  repoId: home.id,
  title: "daily",
  prompt: "Run as instructed.",
  profileId: "claude-code:default:native",
  worktreePath: null,
  branch: null,
  status: "queued",
  origin: "bot",
  baseCommit: null,
  compareId: null,
  bot: "daily",
  startedBy: null,
  createdAt: "2026-12-10T12:00:00.000Z",
  updatedAt: "2026-12-10T12:00:00.000Z",
};

let ledger: Ledger;

beforeEach(() => {
  ledger = openLedger(":memory:");
  ledger.repos.insert(home);
});

afterEach(() => {
  ledger.close();
});

describe("a bot run in the tasks table", () => {
  it("round-trips its home repo, origin and bot name, and task.created carries both", () => {
    expect(ledger.repos.get(home.id)).toEqual(home);
    expect(ledger.tasks.insert(run)).toEqual(run);
    expect(ledger.tasks.get(run.id)).toEqual(run);
    expect(ledger.events.forTask(run.id)[0]).toMatchObject({
      kind: "task.created",
      payload: { task: { origin: "bot", bot: "daily" } },
    });
  });

  it("lists the runs of one bot by name, alone and with a status list", () => {
    ledger.tasks.insert(run);
    ledger.tasks.insert({
      ...run,
      id: "b5tb2wxyzq",
      status: "done",
      createdAt: "2026-12-10T13:00:00.000Z",
    });
    ledger.tasks.insert({ ...run, id: "b5tc2wxyzq", bot: "weekly" });
    ledger.tasks.insert({ ...run, id: "a5tc2wxyzq", origin: "agn", bot: null });
    const ids = (filter: Parameters<Ledger["tasks"]["list"]>[0]) =>
      ledger.tasks.list(filter).map((found) => found.id);
    expect(ids({ bot: "daily" })).toEqual(["b5tb2wxyzq", "b5ta2wxyzq"]);
    expect(ids({ bot: "daily", status: ["queued", "running", "waiting"] })).toEqual(["b5ta2wxyzq"]);
    expect(ids({ bot: "nope" })).toEqual([]);
  });

  it("counts a bot's open runs and leaves finished ones out", () => {
    const statuses = ["queued", "running", "waiting", "done", "failed", "stopped"] as const;
    statuses.forEach((status, index) => {
      ledger.tasks.insert({ ...run, id: `b5s${index + 2}2wxyzq`, status });
    });
    ledger.tasks.insert({ ...run, id: "b5sx2wxyzq", bot: "weekly", status: "running" });
    const open = ledger.tasks.list({ bot: "daily", status: ["queued", "running", "waiting"] });
    expect(open.map((found) => found.status).sort()).toEqual(["queued", "running", "waiting"]);
    expect(ledger.tasks.list({ bot: "daily" })).toHaveLength(6);
  });

  it("reads a task inserted with no bot as bot: null, and a null bot matches no bot filter", () => {
    const plain = TaskSchema.parse({ ...run, id: "a5td2wxyzq", origin: "agn", bot: undefined });
    expect(plain.bot).toBeNull();
    expect(ledger.tasks.insert(plain).bot).toBeNull();
    expect(ledger.tasks.get(plain.id)?.bot).toBeNull();
    expect(ledger.tasks.list({ bot: "daily" })).toEqual([]);
  });
});
