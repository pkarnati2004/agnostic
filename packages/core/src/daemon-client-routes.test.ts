// The method, path and body of each call, read off a stub fetch: the page's calls and the ones the
// CLI shares with it.
import { describe, expect, it } from "vitest";
import { createDaemonClient } from "./daemon-client.js";

type Call = { method: string; url: string; token: string | undefined; body: string | null };

function stubClient(answer: (call: Call) => Response = () => Response.json({}), baseUrl?: string) {
  const calls: Call[] = [];
  const client = createDaemonClient({
    ...(baseUrl === undefined ? {} : { baseUrl }),
    token: "tok",
    fetch: (input, init) => {
      const call = {
        method: init?.method ?? "GET",
        url: String(input),
        token: new Headers(init?.headers).get("authorization") ?? undefined,
        body: typeof init?.body === "string" ? init.body : null,
      };
      calls.push(call);
      return Promise.resolve(answer(call));
    },
  });
  return { client, calls };
}

const lines = (calls: Call[]): string[] => calls.map((call) => `${call.method} ${call.url}`);

describe("createDaemonClient's routes", () => {
  it("sends the bearer token, the method and the path of every call", async () => {
    const { client, calls } = stubClient();
    await client.listRepos({ all: true });
    await client.listAllTasks();
    await client.getTask("t 1");
    await client.profiles();
    await client.stopTask("t1");
    await client.resumeTask("t1");
    await client.handoffTask("t1", { profile: "codex:gpt-5:native", note: "over to you" });
    await client.syncRepo("r1", {});
    expect(lines(calls)).toEqual([
      "GET /repos?all=1",
      "GET /tasks",
      "GET /tasks/t%201",
      "GET /profiles",
      "POST /tasks/t1/stop",
      "POST /tasks/t1/resume",
      "POST /tasks/t1/handoff",
      "POST /repos/r1/sync",
    ]);
    expect(calls[6]?.body).toBe(
      JSON.stringify({ profile: "codex:gpt-5:native", note: "over to you" }),
    );
    expect(calls.every((call) => call.token === "Bearer tok")).toBe(true);
  });

  it("strips a trailing slash from the base it was given", async () => {
    const { client, calls } = stubClient(undefined, "http://127.0.0.1:7431/");
    await client.health();
    expect(calls[0]?.url).toBe("http://127.0.0.1:7431/health");
  });

  it("reads a task's changes, one file's patch, the editors and the open", async () => {
    const { client, calls } = stubClient();
    await client.taskChanges("t1");
    await client.taskDiff("t1", "src/a b.ts");
    await client.editors();
    await client.openTask("t1", { editor: "zed" });
    expect(lines(calls)).toEqual([
      "GET /tasks/t1/changes",
      "GET /tasks/t1/diff?path=src%2Fa%20b.ts",
      "GET /editors",
      "POST /tasks/t1/open",
    ]);
    expect(calls.at(-1)?.body).toBe(JSON.stringify({ editor: "zed" }));
  });

  it("posts a plan the usage bar was told, and the empty body that only re-detects", async () => {
    const { client, calls } = stubClient();
    await client.doctor({});
    await client.doctor({ plans: { claude: "max20" } });
    expect(calls.map((call) => `${call.method} ${call.url} ${call.body}`)).toEqual([
      "POST /doctor {}",
      'POST /doctor {"plans":{"claude":"max20"}}',
    ]);
  });

  it("reads config.yaml, patches the keys the user changed, and reads the catalog", async () => {
    const { client, calls } = stubClient();
    await client.config();
    await client.patchConfig({ appearance: { theme: "ink" } });
    await client.catalog();
    await client.catalogUpdate();
    expect(calls.map((call) => `${call.method} ${call.url} ${call.body}`)).toEqual([
      "GET /config null",
      'PATCH /config {"appearance":{"theme":"ink"}}',
      "GET /catalog null",
      "POST /catalog/update null",
    ]);
  });

  it("reads the snapshot cursor each list carries", async () => {
    const { client } = stubClient((call) =>
      Response.json(
        call.url === "/repos?all=1" ? { repos: [], cursor: 7 } : { tasks: [], cursor: 9 },
      ),
    );
    expect((await client.listRepos({ all: true })).cursor).toBe(7);
    expect((await client.listAllTasks()).cursor).toBe(9);
  });

  it("asks for a recommendation with the signal the next keystroke aborts", async () => {
    let signal: AbortSignal | null = null;
    let sent: string | null = null;
    const client = createDaemonClient({
      token: "tok",
      fetch: (_input, init) => {
        sent = String(init?.body);
        signal = init?.signal ?? null;
        return Promise.resolve(Response.json({ recommendation: null }));
      },
    });
    const controller = new AbortController();
    await client.recommend({ repoId: "r1", prompt: "add a retry budget" }, controller.signal);
    expect(sent).toBe(JSON.stringify({ repoId: "r1", prompt: "add a retry budget" }));
    expect(signal).toBe(controller.signal);
  });

  it("starts a task, and asks for a spec, on the repo by id", async () => {
    const { client, calls } = stubClient(() =>
      Response.json({ task: { id: "t9" } }, { status: 201 }),
    );
    const { task } = await client.runTask("r 1", { prompt: "add a retry budget" });
    await client.writeSpec("r 1", { prompt: "add a retry budget", intent: "debug" });
    expect(lines(calls)).toEqual(["POST /repos/r%201/tasks", "POST /repos/r%201/spec"]);
    expect(calls[1]?.body).toBe(JSON.stringify({ prompt: "add a retry budget", intent: "debug" }));
    expect(task.id).toBe("t9");
  });

  it("posts the clean body, with force only when asked, and deletes with no body", async () => {
    const { client, calls } = stubClient();
    await client.cleanTask("t1", {});
    await client.cleanTask("t1", { force: true });
    await client.deleteTask("t 1");
    expect(lines(calls)).toEqual([
      "POST /tasks/t1/clean",
      "POST /tasks/t1/clean",
      "DELETE /tasks/t%201",
    ]);
    expect(calls.map((call) => call.body)).toEqual(["{}", '{"force":true}', null]);
  });

  it("posts the pr title, and asks for an update and a commit with no body", async () => {
    const { client, calls } = stubClient();
    await client.createPr("t1", { title: "Ship it" });
    await client.createPr("t1", {});
    await client.updateTask("t1");
    await client.commitTask("t 1");
    expect(lines(calls)).toEqual([
      "POST /tasks/t1/pr",
      "POST /tasks/t1/pr",
      "POST /tasks/t1/update",
      "POST /tasks/t%201/commit",
    ]);
    expect(calls.map((call) => call.body)).toEqual([
      JSON.stringify({ title: "Ship it" }),
      "{}",
      null,
      null,
    ]);
  });

  it("reads one compare and posts the sibling a pick keeps", async () => {
    const { client, calls } = stubClient();
    await client.getCompare("cmp 1");
    await client.pickCompare("cmp1", { taskId: "t1" });
    expect(lines(calls)).toEqual(["GET /compares/cmp%201", "POST /compares/cmp1/pick"]);
    expect(calls.at(-1)?.body).toBe(JSON.stringify({ taskId: "t1" }));
  });

  it("registers a repo and reads both answers the daemon gives", async () => {
    // 201 for a repo the daemon inserted, 200 for one it already had or only moved (ADR 032).
    const { client, calls } = stubClient((call) => {
      const created = call.body?.includes("petal") === true;
      return Response.json({ repo: { id: "r1" }, created }, { status: created ? 201 : 200 });
    });
    expect((await client.registerRepo({ path: "/Users/dev/petal", gitInit: false })).created).toBe(
      true,
    );
    expect((await client.registerRepo({ path: "/Users/dev/katha", gitInit: false })).created).toBe(
      false,
    );
    expect(calls[0]).toMatchObject({
      method: "POST",
      url: "/repos",
      body: JSON.stringify({ path: "/Users/dev/petal", gitInit: false }),
    });
  });

  it("lists, adds and removes the machine's connections", async () => {
    const { client, calls } = stubClient();
    await client.listConnections();
    await client.addConnection({ name: "linear", url: "https://mcp.linear.app/mcp" });
    await client.removeConnection("a b");
    expect(lines(calls)).toEqual([
      "GET /connections",
      "POST /connections",
      "DELETE /connections/a%20b",
    ]);
    expect(calls[1]?.body).toBe(
      JSON.stringify({ name: "linear", url: "https://mcp.linear.app/mcp" }),
    );
  });

  it("reads the queue and one run's result, and posts a read mark with no body", async () => {
    const { client, calls } = stubClient();
    await client.queue();
    await client.runResult("t 1");
    await client.markRead("t1");
    expect(lines(calls)).toEqual(["GET /queue", "GET /tasks/t%201/result", "POST /tasks/t1/read"]);
    expect(calls[2]?.body).toBeNull();
  });
});
