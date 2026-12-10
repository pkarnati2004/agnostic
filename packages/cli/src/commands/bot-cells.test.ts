import { LimitsSchema } from "@agnostic/core";
import { describe, expect, it } from "vitest";
import { runMain } from "../program.js";
import { cli, refusal, row } from "./bot-fixture.js";

async function limitsCell(over: Record<string, unknown>): Promise<string> {
  const bots = [row("daily", { limits: LimitsSchema.parse(over) })];
  const test = cli({ listBots: () => Promise.resolve({ bots, folder: "/m/bots" }) });
  await test.parse(["list"]);
  const line = test.out[1] ?? "";
  return line
    .slice(line.indexOf("all") + 3)
    .trim()
    .replace(/\s+\d+$/, "")
    .trim()
    .replace(/^-\s+/, "");
}

describe("agn bot list limits cell", () => {
  it("is - at the defaults", async () => {
    expect(await limitsCell({})).toBe("-");
  });

  it("names each lifted limit alone", async () => {
    expect(await limitsCell({ permissionMode: "edits" })).toBe("edits");
    expect(await limitsCell({ permissionMode: "full" })).toBe("full");
    expect(await limitsCell({ allowPush: true })).toBe("push");
    expect(await limitsCell({ allowPr: true })).toBe("pr");
    expect(await limitsCell({ allowIgnoreBudget: true })).toBe("budget");
    expect(await limitsCell({ allowSkipTests: true })).toBe("skip-tests");
    expect(await limitsCell({ maxRunning: 3 })).toBe("max 3");
  });

  it("lists all of them in the documented order", async () => {
    const all = {
      permissionMode: "full",
      allowPush: true,
      allowPr: true,
      allowIgnoreBudget: true,
      allowSkipTests: true,
      maxRunning: 3,
    };
    expect(await limitsCell(all)).toBe("full,push,pr,budget,skip-tests,max 3");
  });

  it("shows a maxRunning below the default and a repo list in the repos cell", async () => {
    expect(await limitsCell({ maxRunning: 0 })).toBe("max 0");
    const bots = [
      row("daily", { limits: LimitsSchema.parse({ repos: ["r7k2m4pqrs", "h8m3k2pqrs"] }) }),
    ];
    const test = cli({ listBots: () => Promise.resolve({ bots, folder: "/m/bots" }) });
    await test.parse(["list"]);
    expect(test.out[1]).toContain("r7k2m4pqrs,h8m3k2pqrs");
  });
});

describe("agn bot show with every key set", () => {
  it("prints each value, with the repos as a list", async () => {
    const limits = LimitsSchema.parse({
      repos: ["r7k2m4pqrs"],
      maxRunning: 5,
      permissionMode: "edits",
      allowIgnoreBudget: true,
      allowSkipTests: true,
      allowPush: true,
      allowPr: true,
    });
    const bot = row("full", {
      profile: "recommended",
      connections: ["linear"],
      limits,
      openRuns: 2,
    });
    const test = cli({ getBot: () => Promise.resolve({ bot }) });
    await test.parse(["show", "full"]);
    const text = test.out.join("\n");
    for (const line of [
      "profile:           recommended",
      "connections:       linear (set)",
      "repos:             r7k2m4pqrs",
      "maxRunning:        5",
      "permissionMode:    edits",
      "allowIgnoreBudget: true",
      "allowSkipTests:    true",
      "allowPush:         true",
      "allowPr:           true",
      "open runs:         2",
    ]) {
      expect(text).toContain(line);
    }
  });
});

describe("agn bot remove twice", () => {
  it("prints the 404 message and hint the second time, and exits 1", async () => {
    let removed = false;
    const test = cli({
      removeBot: () => {
        if (removed) {
          return Promise.reject(
            refusal("no bot named daily", "bot-not-found", 404, "Run `agn bot list`."),
          );
        }
        removed = true;
        return Promise.resolve({ bot: row("daily") });
      },
    });
    expect(await runMain(["node", "agn", "bot", "remove", "daily"], test.ctx)).toBe(0);
    expect(await runMain(["node", "agn", "bot", "remove", "daily"], test.ctx)).toBe(1);
    expect(test.out).toEqual(["removed /m/bots/daily.md"]);
    expect(test.err).toEqual(["agn: no bot named daily", "  hint: Run `agn bot list`."]);
  });
});

describe("agn bot run --attach with --permission", () => {
  it("prints the daemon's 400 message and hint, and hands nothing over", async () => {
    const hint = "Drop --permission, or drop --attach.";
    const test = cli({
      runBot: () =>
        Promise.reject(
          refusal("--attach cannot set a permission mode", "request-invalid", 400, hint),
        ),
    });
    const argv = ["node", "agn", "bot", "run", "daily", "--attach", "--permission", "edits"];
    expect(await runMain(argv, test.ctx)).toBe(1);
    expect(test.err).toEqual(["agn: --attach cannot set a permission mode", `  hint: ${hint}`]);
    expect(test.seen.spawned).toEqual([]);
  });
});
