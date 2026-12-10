import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BOT_TEMPLATES, LimitsSchema } from "@agnostic/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runMain } from "../program.js";
import { cli, FOLDER, refusal, row } from "./bot-fixture.js";

describe("agn bot add", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "agn-bot-cli-"));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("sends the --from file's text, prints the file and opens it in the editor", async () => {
    const text = "---\nprofile: claude-code\n---\nSay hello.\n";
    await writeFile(join(dir, "daily.md"), text);
    const test = cli({}, { editor: "vim", cwd: dir });
    await test.parse(["add", "daily", "--from", "daily.md"]);
    expect(test.seen.added).toEqual([{ name: "daily", text }]);
    expect(test.seen.opened).toEqual([`${FOLDER}/daily.md`]);
    expect(test.out).toEqual([`created ${FOLDER}/daily.md`, "opened in vim"]);
  });

  it("sends no text without --from, and prints the next step when no editor opens", async () => {
    const test = cli();
    await test.parse(["add", "daily"]);
    expect(test.seen.added).toEqual([{ name: "daily" }]);
    expect(test.out).toEqual([
      `created ${FOLDER}/daily.md`,
      `edit ${FOLDER}/daily.md, then run agn bot run daily`,
    ]);
  });

  it("prints the response with --json and opens no editor", async () => {
    const test = cli({}, { editor: "vim" });
    test.ctx.json = true;
    await test.parse(["add", "daily"]);
    expect(JSON.parse(test.out.join("\n"))).toEqual({ bot: row("daily") });
    expect(test.seen.opened).toEqual([]);
  });

  it("refuses a --from file that does not exist before asking the daemon", async () => {
    const test = cli({}, { cwd: dir });
    await expect(test.parse(["add", "daily", "--from", "nope.md"])).rejects.toMatchObject({
      code: "path-not-found",
    });
    expect(test.seen.added).toEqual([]);
  });

  it("prints the daemon's refusal of a file with no settings as message and hint", async () => {
    await writeFile(join(dir, "plain.md"), "# Daily\n");
    const hint = "Start the file with a --- line and put the settings below it.";
    const test = cli(
      {
        addBot: () =>
          Promise.reject(refusal(`${dir}/plain.md: no opening ---`, "bot-file-invalid", 400, hint)),
      },
      { cwd: dir },
    );
    const code = await runMain(
      ["node", "agn", "bot", "add", "daily", "--from", "plain.md"],
      test.ctx,
    );
    expect(code).toBe(1);
    expect(test.err).toEqual([`agn: ${dir}/plain.md: no opening ---`, `  hint: ${hint}`]);
    expect(test.out).toEqual([]);
  });
});

describe("agn bot add --template", () => {
  it("sends the starter bot's text and prints the two lines as without it", async () => {
    const test = cli();
    await test.parse(["add", "brief", "--template", "daily-brief"]);
    expect(test.seen.added).toEqual([{ name: "brief", text: BOT_TEMPLATES["daily-brief"] }]);
    expect(test.out).toEqual([
      `created ${FOLDER}/brief.md`,
      `edit ${FOLDER}/brief.md, then run agn bot run brief`,
    ]);
  });

  it("refuses a name that is not a template, lists the three and sends nothing", async () => {
    const test = cli();
    const code = await runMain(["node", "agn", "bot", "add", "x", "--template", "nope"], test.ctx);
    expect(code).toBe(2);
    expect(test.err.join("\n")).toContain(
      "Allowed choices are coding-lead, daily-brief, inbox-sorter.",
    );
    expect(test.seen.added).toEqual([]);
  });

  it("refuses --template with --from and sends nothing", async () => {
    const test = cli();
    const argv = ["node", "agn", "bot", "add", "x", "--template", "daily-brief"];
    const code = await runMain([...argv, "--from", "daily.md"], test.ctx);
    expect(code).toBe(2);
    expect(test.err.join("\n")).toContain(
      "option '--template <name>' cannot be used with option '--from <file>'",
    );
    expect(test.seen.added).toEqual([]);
  });

  it("prints the response with --json and opens no editor", async () => {
    const test = cli({}, { editor: "vim" });
    test.ctx.json = true;
    await test.parse(["add", "x", "--template", "inbox-sorter"]);
    expect(test.seen.added).toEqual([{ name: "x", text: BOT_TEMPLATES["inbox-sorter"] }]);
    expect(JSON.parse(test.out.join("\n"))).toEqual({ bot: row("x") });
    expect(test.seen.opened).toEqual([]);
  });

  it("lists the three templates in agn bot add --help", async () => {
    const test = cli();
    expect(await runMain(["node", "agn", "bot", "add", "--help"], test.ctx)).toBe(0);
    const help = test.out.join("\n").replace(/\s+/g, " ");
    expect(help).toContain('(choices: "coding-lead", "daily-brief", "inbox-sorter")');
  });
});

describe("agn bot list", () => {
  it("prints a table with the limits beyond the defaults, and a bad file's problem on its row", async () => {
    const limits = LimitsSchema.parse({ permissionMode: "edits", allowPush: true, maxRunning: 3 });
    const bots = [
      row("broken", { problem: "/m/bots/broken.md: maxRunning: expected a number" }),
      row("daily", { connections: ["linear"], openRuns: 1 }),
      row("weekly", { limits, profile: "recommended" }),
    ];
    const test = cli({ listBots: () => Promise.resolve({ bots, folder: FOLDER }) });
    await test.parse(["list"]);
    expect(test.out).toEqual([
      "name    profile      repos  connections  limits            runs",
      "broken  invalid: /m/bots/broken.md: maxRunning: expected a number",
      "daily   claude-code  all    linear       -                    1",
      "weekly  recommended  all    -            edits,push,max 3     0",
    ]);
  });

  it("says where bots go when there are none", async () => {
    const test = cli({ listBots: () => Promise.resolve({ bots: [], folder: FOLDER }) });
    await test.parse(["list"]);
    expect(test.out).toEqual([`no bots in ${FOLDER}; run agn bot add <name>`]);
  });

  it("says no memory folder is set and exits 0, and passes the refusal on with --json", async () => {
    const notSet = () =>
      Promise.reject(refusal("no memory folder", "memory-not-set", 409, "Run `agn memory init`."));
    const test = cli({ listBots: notSet });
    expect(await runMain(["node", "agn", "bot", "list"], test.ctx)).toBe(0);
    expect(test.out).toEqual(["no memory folder set; run agn memory init"]);
    const json = cli({ listBots: notSet });
    expect(await runMain(["node", "agn", "bot", "list", "--json"], json.ctx)).toBe(1);
    expect(JSON.parse(json.err.join("\n"))).toMatchObject({ error: { code: "memory-not-set" } });
  });
});

describe("agn bot show", () => {
  it("prints every key, the connections' state, the open runs and the instructions", async () => {
    const bot = row("daily", {
      connections: ["linear", "github"],
      unknownConnections: ["github"],
      openRuns: 1,
      instructions: "Read the inbox.\n\nSummarize it.",
    });
    const test = cli({ getBot: () => Promise.resolve({ bot }) });
    await test.parse(["show", "daily"]);
    expect(test.out).toEqual([
      "profile:           claude-code",
      "connections:       linear (set), github (unknown)",
      "delivery:          not delivered until secrets land",
      "repos:             all",
      "maxRunning:        2",
      "permissionMode:    default",
      "allowIgnoreBudget: false",
      "allowSkipTests:    false",
      "allowPush:         false",
      "allowPr:           false",
      "open runs:         1",
      "",
      "Read the inbox.",
      "",
      "Summarize it.",
    ]);
  });

  it("prints - for no connections, and no delivery line", async () => {
    const test = cli({ getBot: () => Promise.resolve({ bot: row("daily") }) });
    await test.parse(["show", "daily"]);
    expect(test.out).toContain("connections:       -");
    expect(test.out.some((line) => line.startsWith("delivery:"))).toBe(false);
  });

  it("prints the daemon's bot-file-invalid as message and hint", async () => {
    const test = cli({
      getBot: () =>
        Promise.reject(refusal("/m/bots/x.md: bad", "bot-file-invalid", 400, "Allowed keys: x.")),
    });
    expect(await runMain(["node", "agn", "bot", "show", "x"], test.ctx)).toBe(1);
    expect(test.err).toEqual(["agn: /m/bots/x.md: bad", "  hint: Allowed keys: x."]);
  });
});

describe("agn bot remove", () => {
  it("prints the file it removed, or the response with --json", async () => {
    const removeBot = () => Promise.resolve({ bot: row("daily") });
    const test = cli({ removeBot });
    await test.parse(["remove", "daily"]);
    expect(test.out).toEqual([`removed ${FOLDER}/daily.md`]);
    const json = cli({ removeBot });
    json.ctx.json = true;
    await json.parse(["remove", "daily"]);
    expect(JSON.parse(json.out.join("\n"))).toEqual({ bot: row("daily") });
  });

  it("prints bot-not-found as message and hint, exiting 1", async () => {
    const test = cli({
      removeBot: () =>
        Promise.reject(refusal("no bot named daily", "bot-not-found", 404, "Run `agn bot list`.")),
    });
    expect(await runMain(["node", "agn", "bot", "remove", "daily"], test.ctx)).toBe(1);
    expect(test.err).toEqual(["agn: no bot named daily", "  hint: Run `agn bot list`."]);
  });
});
