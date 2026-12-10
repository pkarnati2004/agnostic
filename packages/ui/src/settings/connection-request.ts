import type { AddConnectionRequest } from "@agnostic/core";

export type KeyValue = { key: string; value: string };

export type ConnectionForm = {
  name: string;
  kind: "remote" | "stdio";
  url: string;
  headers: KeyValue[];
  command: string;
  /** One argument per line. */
  args: string;
  env: KeyValue[];
  /** An empty list is no repos: only a bot that names the connection gets it. */
  repos: "all" | string[];
};

export const BLANK_CONNECTION: ConnectionForm = {
  name: "",
  kind: "remote",
  url: "",
  headers: [],
  command: "",
  args: "",
  env: [],
  repos: [],
};

/**
 * The body `agn connect` would send for the same answers. Values go as typed: whether one is a
 * `$NAME` or a literal that looks like a token is the daemon's call, so the page never decides it.
 */
export function connectionRequest(
  form: ConnectionForm,
): { body: AddConnectionRequest } | { problem: string } {
  const name = form.name.trim();
  if (name === "") {
    return { problem: "Give the connection a name." };
  }
  const repos = form.repos === "all" || form.repos.length > 0 ? { repos: form.repos } : {};
  if (form.kind === "remote") {
    const url = form.url.trim();
    if (url === "") {
      return { problem: "A remote connection needs a URL." };
    }
    const headers = pairs(form.headers, "header");
    if (typeof headers === "string") {
      return { problem: headers };
    }
    return { body: { name, url, ...withPairs("headers", headers), ...repos } };
  }
  const command = form.command.trim();
  if (command === "") {
    return { problem: "A command connection needs a command." };
  }
  const env = pairs(form.env, "variable");
  if (typeof env === "string") {
    return { problem: env };
  }
  const args = form.args
    .split("\n")
    .map((arg) => arg.trim())
    .filter((arg) => arg !== "");
  return {
    body: {
      name,
      command,
      ...(args.length > 0 ? { args } : {}),
      ...withPairs("env", env),
      ...repos,
    },
  };
}

/** The filled rows as a record, or the problem with them. A row left wholly blank is skipped. */
function pairs(rows: KeyValue[], noun: string): Record<string, string> | string {
  // No prototype, so `constructor` is a free name and `__proto__` is a key like any other.
  const record: Record<string, string> = Object.create(null);
  for (const row of rows) {
    const key = row.key.trim();
    if (key === "" && row.value === "") {
      continue;
    }
    if (key === "") {
      return `Each ${noun} needs a name.`;
    }
    if (Object.hasOwn(record, key)) {
      return `${key} is given twice.`;
    }
    record[key] = row.value;
  }
  return record;
}

function withPairs<K extends "headers" | "env">(
  key: K,
  record: Record<string, string>,
): Partial<Record<K, Record<string, string>>> {
  return Object.keys(record).length === 0
    ? {}
    : ({ [key]: record } as Partial<Record<K, Record<string, string>>>);
}
