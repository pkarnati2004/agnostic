import type { SecretRow } from "@agnostic/core";
import { Command } from "commander";
import { type CliContext, writeJson } from "../context.js";
import { type Column, renderTable } from "../table.js";

export type SecretReader = (name: string) => Promise<string>;

const COLUMNS: Column<SecretRow>[] = [
  { header: "name", value: (row) => row.name },
  { header: "state", value: secretState },
  { header: "used by", value: (row) => (row.usedBy.length === 0 ? "-" : row.usedBy.join(", ")) },
];

export function secretCommand(ctx: CliContext, readSecret?: SecretReader): Command {
  return new Command("secret")
    .description("store, list or remove credentials agents and connections reference as $NAME")
    .addCommand(setCommand(ctx, readSecret))
    .addCommand(listCommand(ctx))
    .addCommand(removeCommand(ctx));
}

function setCommand(ctx: CliContext, readSecret?: SecretReader): Command {
  return new Command("set")
    .description("store a secret from stdin (or a hidden prompt on a terminal)")
    .argument("<name>", "environment variable name, e.g. LINEAR_API_KEY")
    .action(async (name: string) => {
      const value = await (readSecret ? readSecret(name) : readFromInput(ctx, name));
      const response = await (await ctx.client()).setSecret(name, value);
      if (ctx.json) {
        writeJson(ctx.io, response);
        return;
      }
      const where = response.store === "keychain" ? "keychain" : `file ${ctx.paths.secrets}`;
      ctx.io.out(`set ${response.name} (${where})`);
    });
}

function listCommand(ctx: CliContext): Command {
  return new Command("list")
    .description("list known secret names, their state and where they are used")
    .action(async () => {
      const response = await (await ctx.client()).listSecrets();
      if (ctx.json) {
        writeJson(ctx.io, response);
        return;
      }
      ctx.io.out(`store: ${response.store}`);
      if (response.secrets.length === 0) {
        ctx.io.out("no secrets yet; run agn secret set <NAME>");
        return;
      }
      for (const line of renderTable(response.secrets, COLUMNS)) {
        ctx.io.out(line);
      }
    });
}

function removeCommand(ctx: CliContext): Command {
  return new Command("remove")
    .description("remove a stored secret")
    .argument("<name>", "environment variable name")
    .action(async (name: string) => {
      const response = await (await ctx.client()).removeSecret(name);
      if (ctx.json) {
        writeJson(ctx.io, response);
        return;
      }
      ctx.io.out(`removed ${response.name}`);
    });
}

function secretState(row: SecretRow): string {
  if (row.source === "secret") {
    return "set";
  }
  if (row.source === "environment") {
    return "set (environment)";
  }
  return "not set";
}

/** Piped stdin strips one trailing newline; an interactive terminal prompts with echo off. */
async function readFromInput(ctx: CliContext, name: string): Promise<string> {
  if (ctx.stdin.isTTY === true && hasRawMode(ctx.stdin)) {
    return await readHidden(ctx.stdin, name);
  }
  const chunks: Buffer[] = [];
  for await (const chunk of ctx.stdin) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk, "utf8") : Buffer.from(chunk));
  }
  return Buffer.concat(chunks)
    .toString("utf8")
    .replace(/\r?\n$/, "");
}

type RawStream = CliContext["stdin"] & { setRawMode(mode: boolean): void };

function hasRawMode(stream: CliContext["stdin"]): stream is RawStream {
  return typeof (stream as Partial<RawStream>).setRawMode === "function";
}

/** Reads a single line from a TTY without echoing characters to the screen. */
function readHidden(stdin: RawStream, name: string): Promise<string> {
  return new Promise((resolve, reject) => {
    process.stderr.write(`value for ${name}: `);
    let value = "";
    stdin.setRawMode(true);
    stdin.resume();
    const cleanup = () => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stderr.write("\n");
    };
    const onData = (chunk: Buffer | string) => {
      const text = typeof chunk === "string" ? chunk : chunk.toString("utf8");
      for (const ch of text) {
        if (ch === "\u0003") {
          cleanup();
          reject(new Error("aborted"));
          return;
        }
        if (ch === "\r" || ch === "\n") {
          cleanup();
          resolve(value);
          return;
        }
        if (ch === "\u007f" || ch === "\b") {
          value = value.slice(0, -1);
        } else {
          value += ch;
        }
      }
    };
    stdin.on("data", onData);
  });
}
