import { describe, expect, it } from "vitest";
import { BLANK_CONNECTION, type ConnectionForm, connectionRequest } from "./connection-request";

const REMOTE: ConnectionForm = {
  ...BLANK_CONNECTION,
  name: "linear",
  url: "https://mcp.linear.app/mcp",
  headers: [{ key: "Authorization", value: "$LINEAR" }],
  repos: "all",
};

const STDIO: ConnectionForm = {
  ...BLANK_CONNECTION,
  name: "files",
  kind: "stdio",
  command: "npx",
  args: "-y\nserver",
};

describe("connectionRequest", () => {
  it("sends a remote's URL, its headers as typed and all repos", () => {
    expect(connectionRequest(REMOTE)).toEqual({
      body: {
        name: "linear",
        url: "https://mcp.linear.app/mcp",
        headers: { Authorization: "$LINEAR" },
        repos: "all",
      },
    });
  });

  it("sends a command's args one per line and omits repos when none is picked", () => {
    expect(connectionRequest(STDIO)).toEqual({
      body: { name: "files", command: "npx", args: ["-y", "server"] },
    });
  });

  it("sends the env and the picked repos of a command", () => {
    const form = { ...STDIO, args: "", env: [{ key: "ROOT", value: "/srv" }], repos: ["r1"] };
    expect(connectionRequest(form)).toEqual({
      body: { name: "files", command: "npx", env: { ROOT: "/srv" }, repos: ["r1"] },
    });
  });

  it("skips a blank row and the other transport's fields", () => {
    const form = { ...REMOTE, headers: [{ key: "", value: "" }], command: "npx", repos: [] };
    expect(connectionRequest(form)).toEqual({
      body: { name: "linear", url: "https://mcp.linear.app/mcp" },
    });
  });

  it("is a problem for a blank name, a remote with no URL or a command with none", () => {
    expect(connectionRequest({ ...REMOTE, name: "  " })).toEqual({
      problem: "Give the connection a name.",
    });
    expect(connectionRequest({ ...REMOTE, url: "" })).toEqual({
      problem: "A remote connection needs a URL.",
    });
    expect(connectionRequest({ ...STDIO, command: "" })).toEqual({
      problem: "A command connection needs a command.",
    });
  });

  it("is a problem for a value with no key and for a key given twice", () => {
    expect(connectionRequest({ ...REMOTE, headers: [{ key: "", value: "$X" }] })).toEqual({
      problem: "Each header needs a name.",
    });
    const twice = [
      { key: "A", value: "$X" },
      { key: "A", value: "$Y" },
    ];
    expect(connectionRequest({ ...STDIO, env: twice })).toEqual({ problem: "A is given twice." });
  });

  it("takes constructor and __proto__ as plain names, once each", () => {
    const env = [
      { key: "constructor", value: "$A" },
      { key: "__proto__", value: "$B" },
    ];
    const request = connectionRequest({ ...STDIO, env });
    const sent = "body" in request ? (request.body.env ?? {}) : {};
    expect(Object.entries(sent)).toEqual([
      ["constructor", "$A"],
      ["__proto__", "$B"],
    ]);
    const twice = [...env, { key: "constructor", value: "$C" }];
    expect(connectionRequest({ ...STDIO, env: twice })).toEqual({
      problem: "constructor is given twice.",
    });
  });
});
